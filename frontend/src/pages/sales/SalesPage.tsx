import {
  useState, useEffect, useRef, useContext, useCallback, useReducer, memo,
} from 'react';
import { addMoney, mulMoney, applyBps, ZERO_PAISA, type Paisa, type Bps } from '@dawlance/shared';
import { useNavigate } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Toolbar } from '@/components/shell/Toolbar.js';
import { Modal } from '@/components/base/Modal.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Select } from '@/components/base/Select.js';
import { Button } from '@/components/base/Button.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { useDebounce } from '@/hooks/useDebounce.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';
import { AppContext } from '@/contexts/AppContext.js';
import { getProductImagePath } from '@/utils/getAssetPath.js';
import { resizeCloud } from '@/utils/catalog.js';
import { ProductDetailModal } from '@/components/sales/ProductDetailModal.js';
import { CheckoutDialog } from '@/components/sales/CheckoutDialog.js';
import styles from './SalesPage.module.css';

/* ── Types ── */

interface Category { id: string; name: string; parent_id?: string | null; sort_order?: number; product_count?: number; }

interface Product {
  id: string; model_code: string; name: string; category_id: string;
  cash_price: number; qty_on_hand: number; is_serialized: number;
  image_filename?: string | null;
  thumbnail_url?: string | null;
  specs?: Record<string, string> | string | null;
}

interface ProductsPage {
  products: Product[];
  pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean };
}

interface InvoiceItem {
  key: string;
  product_id: string; product_name: string; model_code: string;
  unit_sale_price: number; quantity: number;
  serial_no?: string; is_serialized: boolean;
}

interface Customer {
  id: string; full_name: string; phone: string; balance: number; customer_code: string;
}

interface PlanTemplate {
  id: string; name: string; installments_count: number | null;
  markup_value: number; advance_value: number; advance_type: string;
}

interface HeldInvoice {
  id: string; customer: Customer | null; items: InvoiceItem[];
  sale_type: 'cash' | 'credit' | 'installment'; held_at: string;
}

/* ── Invoice reducer ── */

type InvoiceAction =
  | { type: 'ADD'; product: Product; qty: number }
  | { type: 'REMOVE'; key: string }
  | { type: 'QTY'; key: string; delta: number }
  | { type: 'REPLACE'; items: InvoiceItem[] }
  | { type: 'CLEAR' };

function invoiceReducer(state: InvoiceItem[], action: InvoiceAction): InvoiceItem[] {
  switch (action.type) {
    case 'ADD': {
      const existing = state.find(i => i.product_id === action.product.id && !i.is_serialized);
      if (existing && !action.product.is_serialized) {
        return state.map(i =>
          i.key === existing.key
            ? { ...i, quantity: Math.min(i.quantity + action.qty, action.product.qty_on_hand) }
            : i,
        );
      }
      return [...state, {
        key: `${action.product.id}-${Date.now()}`,
        product_id: action.product.id,
        product_name: action.product.name,
        model_code: action.product.model_code,
        unit_sale_price: action.product.cash_price,
        quantity: action.qty,
        is_serialized: !!action.product.is_serialized,
      }];
    }
    case 'REMOVE': return state.filter(i => i.key !== action.key);
    case 'QTY': return state.map(i =>
      i.key === action.key ? { ...i, quantity: Math.max(1, i.quantity + action.delta) } : i,
    );
    case 'REPLACE': return action.items;
    case 'CLEAR': return [];
  }
}

/* ── Mock fallbacks (categories only — products come from paginated API) ── */


const HELD_KEY = 'ims_held_invoices';
function loadHeld(): HeldInvoice[] {
  try { return JSON.parse(localStorage.getItem(HELD_KEY) ?? '[]'); } catch { return []; }
}
function saveHeld(list: HeldInvoice[]) { localStorage.setItem(HELD_KEY, JSON.stringify(list)); }

/* ── Category Tabs ── */

function CategoryTabs({ categories, selected, onChange }: {
  categories: Category[]; selected: string; onChange: (id: string) => void;
}) {
  return (
    <div className={styles.categoryTabs}>
      <button
        className={`${styles.tab} ${selected === 'all' ? styles.tabActive : ''}`}
        onClick={() => onChange('all')}
      >All</button>
      {categories.map(cat => (
        <button
          key={cat.id}
          className={`${styles.tab} ${selected === cat.id ? styles.tabActive : ''}`}
          onClick={() => onChange(cat.id)}
        >{cat.name}</button>
      ))}
    </div>
  );
}

/* ── Skeleton card ── */

function ProductCardSkeleton() {
  return (
    <div className={styles.productCard} style={{ cursor: 'default', pointerEvents: 'none' }}>
      <div className={`${styles.productImage} ${styles.skeletonBlock}`} />
      <div className={styles.productInfo}>
        <div className={styles.skeletonLine} style={{ width: '80%', height: 12 }} />
        <div className={styles.skeletonLine} style={{ width: '55%', height: 10, marginTop: 3 }} />
        <div className={styles.skeletonLine} style={{ width: '45%', height: 13, marginTop: 5 }} />
      </div>
    </div>
  );
}

/* ── Product Card (memoized) ── */

const ProductCard = memo(function ProductCard({
  product, onClick,
}: { product: Product; onClick: (p: Product) => void }) {
  const disabled = product.qty_on_hand === 0;
  const isLow = product.qty_on_hand > 0 && product.qty_on_hand <= 5;
  const [imgSrc, setImgSrc] = useState(
    product.thumbnail_url ? resizeCloud(product.thumbnail_url, 200) : getProductImagePath(product.image_filename),
  );
  const [imgLoaded, setImgLoaded] = useState(false);

  return (
    <div
      className={`${styles.productCard} ${disabled ? styles.productCardDisabled : ''}`}
      onClick={() => !disabled && onClick(product)}
    >
      <div className={styles.productImage}>
        <img
          src={imgSrc}
          alt={product.name}
          loading="lazy"
          decoding="async"
          style={{
            width: '100%', height: '100%', objectFit: 'contain', padding: '8px',
            boxSizing: 'border-box', opacity: imgLoaded ? 1 : 0, transition: 'opacity 150ms ease',
          }}
          onLoad={() => setImgLoaded(true)}
          onError={() => { setImgSrc(getProductImagePath(null)); setImgLoaded(true); }}
        />
      </div>
      <div className={styles.productInfo}>
        <div className={styles.productName}>{product.name}</div>
        <div className={styles.productModel}>{product.model_code}</div>
        <div className={styles.productPrice}><MoneyDisplay amount={product.cash_price} size="sm" /></div>
        {product.qty_on_hand === 0
          ? <div className={styles.stockOut}><span className={styles.dotRed} />Out of Stock</div>
          : isLow
          ? <div className={styles.stockLow}><span className={styles.dotGreen} />Low ({product.qty_on_hand})</div>
          : <div className={styles.stockIn}><span className={styles.dotGreen} />In Stock ({product.qty_on_hand})</div>
        }
      </div>
    </div>
  );
}, (prev, next) =>
  prev.product.id === next.product.id &&
  prev.product.qty_on_hand === next.product.qty_on_hand &&
  prev.onClick === next.onClick,
);

/* ── Virtual Product Grid ── */

const PAGE_SIZE = 50;

function VirtualProductGrid({
  categoryId, search, onProductClick,
}: {
  categoryId: string | undefined;
  search: string;
  onProductClick: (p: Product) => void;
}) {
  const api = useApi();
  const apiRef = useRef(api);
  apiRef.current = api;
  const parentRef = useRef<HTMLDivElement>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  const pageRef = useRef(1);
  const fetchingRef = useRef(false);
  const [columns, setColumns] = useState(() =>
    window.matchMedia('(max-width: 768px)').matches ? 2 : 5,
  );
  const cacheRef = useRef<Map<string, { products: Product[]; hasMore: boolean; nextPage: number }>>(new Map());

  /* Responsive columns via ResizeObserver */
  useEffect(() => {
    if (!parentRef.current) return;
    const mobileQuery = window.matchMedia('(max-width: 768px)');
    const observer = new ResizeObserver(entries => {
      if (mobileQuery.matches) { setColumns(2); return; }
      const w = entries[0]?.contentRect.width ?? 0;
      setColumns(Math.max(3, Math.min(Math.floor(w / 163), 8)));
    });
    const onMediaChange = () => {
      if (mobileQuery.matches) setColumns(2);
    };
    mobileQuery.addEventListener('change', onMediaChange);
    observer.observe(parentRef.current);
    return () => { observer.disconnect(); mobileQuery.removeEventListener('change', onMediaChange); };
  }, []);

  const cacheKey = `${categoryId ?? 'all'}|${search}`;

  const fetchPage = useCallback(async (page: number) => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    if (page === 1) setInitialLoading(true); else setLoading(true);

    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (categoryId) params.set('category_id', categoryId);
      if (search) params.set('search', search);
      const result = await apiRef.current.get<ProductsPage>(`/api/products?${params}`);
      const newProducts = result.products;
      const more = result.pagination.hasMore;
      setProducts(prev => page === 1 ? newProducts : [...prev, ...newProducts]);
      setHasMore(more);
      pageRef.current = page + 1;
      // Update cache
      cacheRef.current.set(cacheKey, {
        products: page === 1 ? newProducts : [...(cacheRef.current.get(cacheKey)?.products ?? []), ...newProducts],
        hasMore: more,
        nextPage: page + 1,
      });
    } catch {
      // silent — auth error redirects automatically via useApi
    } finally {
      fetchingRef.current = false;
      setInitialLoading(false);
      setLoading(false);
    }
  }, [categoryId, search, cacheKey]);

  /* Reset and fetch when filters change */
  useEffect(() => {
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setProducts(cached.products);
      setHasMore(cached.hasMore);
      pageRef.current = cached.nextPage;
      setInitialLoading(false);
      return;
    }
    setProducts([]);
    pageRef.current = 1;
    setHasMore(true);
    void fetchPage(1);
  }, [cacheKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Virtualizer setup */
  const rowCount = Math.ceil(products.length / columns);
  const totalRows = rowCount + (loading ? 1 : 0);

  const virtualizer = useVirtualizer({
    count: totalRows,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 220,
    overscan: 3,
  });

  /* Infinite scroll trigger */
  useEffect(() => {
    const items = virtualizer.getVirtualItems();
    const last = items[items.length - 1];
    if (!last || !hasMore || fetchingRef.current) return;
    if (last.index >= rowCount - 2) {
      void fetchPage(pageRef.current);
    }
  });

  if (initialLoading) {
    return (
      <div className={styles.productGrid} style={{ padding: 0 }}>
        {Array.from({ length: 20 }).map((_, i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    );
  }

  if (products.length === 0 && !loading) {
    return <div className={styles.emptyGrid}>No products found</div>;
  }

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div ref={parentRef} style={{ overflow: 'auto', flex: 1, minHeight: 0 }}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualItems.map(vrow => {
          const isLoader = vrow.index >= rowCount;
          const startIdx = vrow.index * columns;
          const rowProducts = isLoader ? [] : products.slice(startIdx, startIdx + columns);

          return (
            <div
              key={vrow.key}
              data-index={vrow.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${vrow.start}px)`,
                display: 'grid',
                gridTemplateColumns: `repeat(${columns}, 1fr)`,
                gap: 10,
                padding: '0 12px',
                boxSizing: 'border-box',
                paddingBottom: 10,
              }}
            >
              {isLoader
                ? Array.from({ length: columns }).map((_, i) => <ProductCardSkeleton key={i} />)
                : rowProducts.map(p => (
                    <ProductCard key={p.id} product={p} onClick={onProductClick} />
                  ))
              }
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Customer Search Overlay ── */

function CustomerSearchOverlay({ onSelect, onNewCustomer, onClose }: {
  onSelect: (c: Customer) => void; onNewCustomer: () => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const dq = useDebounce(q, 300);
  const inputRef = useRef<HTMLInputElement>(null);
  const { data: cusData, loading } = useQuery<Customer[]>(`/api/customers?q=${encodeURIComponent(dq)}`);
  const matches = Array.isArray(cusData) ? cusData : [];
  useEffect(() => { inputRef.current?.focus(); }, []);

  return (
    <div className={styles.customerOverlay}>
      <div className={styles.customerOverlaySearch}>
        <input
          ref={inputRef}
          className={styles.customerOverlayInput}
          placeholder="Search by name, phone or code..."
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => e.key === 'Escape' && onClose()}
        />
      </div>
      <div className={styles.customerOverlayList}>
        {loading ? (
          <div className={styles.customerOverlayEmpty}>Searching...</div>
        ) : matches.length === 0 ? (
          <div className={styles.customerOverlayEmpty}>No customers found</div>
        ) : matches.map(c => (
          <div key={c.id} className={styles.customerOverlayItem} onClick={() => onSelect(c)}>
            <div className={styles.customerOverlayName}>{c.full_name}</div>
            <div className={styles.customerOverlayMeta}>
              <span>{c.phone}</span>
              {c.balance > 0 && (
                <span className={styles.customerOverlayBalance}>
                  Bal: <MoneyDisplay amount={c.balance} size="sm" />
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className={styles.customerOverlayAdd}>
        <button className={styles.customerOverlayAddBtn} onClick={onNewCustomer}>
          + New Customer
        </button>
      </div>
    </div>
  );
}

/* ── Invoice Panel ── */

function InvoicePanel({
  customer, onCustomerSelect, onCustomerDeselect,
  items, dispatch,
  saleType, onSaleType,
  plans, selectedPlan, onPlanSelect,
  advance, onAdvance,
  subtotal, onProceed,
}: {
  customer: Customer | null;
  onCustomerSelect: (c: Customer) => void;
  onCustomerDeselect: () => void;
  items: InvoiceItem[];
  dispatch: React.Dispatch<InvoiceAction>;
  saleType: 'cash' | 'credit' | 'installment';
  onSaleType: (t: 'cash' | 'credit' | 'installment') => void;
  plans: PlanTemplate[];
  selectedPlan: PlanTemplate | null;
  onPlanSelect: (p: PlanTemplate | null) => void;
  advance: string;
  onAdvance: (v: string) => void;
  subtotal: number;
  onProceed: () => void;
}) {
  const [showCustomerSearch, setShowCustomerSearch] = useState(false);
  const needsCustomer = saleType === 'credit' || saleType === 'installment';
  const needsPlan = saleType === 'installment';
  const proceedDisabled =
    items.length === 0 ||
    (needsCustomer && !customer) ||
    (needsPlan && !selectedPlan);

  return (
    <div className={styles.invoicePanel}>
      <div className={styles.invoiceHeader}>
        <div className={styles.invoiceTitle}>Invoice</div>
      </div>

      <div className={styles.customerSection}>
        {customer ? (
          <div className={styles.customerSelected}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className={styles.customerName}>{customer.full_name}</div>
              <div className={styles.customerPhone}>{customer.phone}</div>
              {customer.balance > 0 && (
                <div className={styles.customerBalance}>Owes: <MoneyDisplay amount={customer.balance} size="sm" /></div>
              )}
            </div>
            <button className={styles.customerDeselect} onClick={onCustomerDeselect}>×</button>
          </div>
        ) : (
          <div className={styles.customerNone}>
            <span className={styles.customerNoneText}>Walk-in Customer</span>
            <button className={styles.customerSelectBtn} onClick={() => setShowCustomerSearch(true)}>
              Select Customer
            </button>
          </div>
        )}
        {showCustomerSearch && (
          <CustomerSearchOverlay
            onSelect={c => { setShowCustomerSearch(false); onCustomerSelect(c); }}
            onNewCustomer={() => setShowCustomerSearch(false)}
            onClose={() => setShowCustomerSearch(false)}
          />
        )}
      </div>

      <div className={styles.invoiceItems}>
        {items.length === 0 ? (
          <div className={styles.invoiceEmpty}>No items added yet.<br />Click a product to add.</div>
        ) : items.map(item => (
          <div key={item.key} className={styles.invoiceItem}>
            <div className={styles.invoiceItemInfo}>
              <div className={styles.invoiceItemName}>{item.product_name}</div>
              {item.serial_no && <div className={styles.invoiceItemSerial}>S/N: {item.serial_no}</div>}
            </div>
            <div className={styles.invoiceItemControls}>
              <button className={styles.qtyBtn} onClick={() => dispatch({ type: 'QTY', key: item.key, delta: -1 })}>−</button>
              <span className={styles.qtyValue}>{item.quantity}</span>
              <button className={styles.qtyBtn} onClick={() => dispatch({ type: 'QTY', key: item.key, delta: +1 })}>+</button>
            </div>
            <div className={styles.invoiceItemPrice}>
              <MoneyDisplay amount={item.unit_sale_price * item.quantity} size="sm" />
            </div>
            <button className={styles.removeBtn} onClick={() => dispatch({ type: 'REMOVE', key: item.key })}>×</button>
          </div>
        ))}
      </div>

      {items.length > 0 && (
        <div className={styles.totalsSection}>
          <div className={styles.totalRow}>
            <span className={styles.totalLabel}>Subtotal</span>
            <span className={styles.totalValue}><MoneyDisplay amount={subtotal} size="sm" /></span>
          </div>
          <div className={`${styles.totalRow} ${styles.totalPayableRow}`}>
            <span className={styles.totalLabel}>Total Payable</span>
            <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--color-primary)' }}>
              <MoneyDisplay amount={subtotal} size="md" />
            </span>
          </div>
        </div>
      )}

      <div className={styles.saleTypeSection}>
        <div className={styles.saleTypeLabel}>Sale Type</div>
        <div className={styles.radioGroup}>
          {(['cash', 'credit', 'installment'] as const).map(t => (
            <label key={t} className={styles.radioItem}>
              <input type="radio" name="saleType" value={t} checked={saleType === t}
                onChange={() => onSaleType(t)} />
              {SALE_TYPE_LABELS[t]}
            </label>
          ))}
        </div>
        {needsCustomer && !customer && (
          <div style={{ marginTop: '5px', fontSize: '11px', color: 'var(--color-warning)', fontWeight: 600 }}>
            * Customer required for {SALE_TYPE_LABELS[saleType]}
          </div>
        )}
        {saleType === 'installment' && (
          <div className={styles.planSelector}>
            <Select value={selectedPlan?.id ?? ''} onChange={e => {
              const p = plans.find(pt => pt.id === e.target.value) ?? null;
              onPlanSelect(p);
              if (p && p.advance_type === 'percent') onAdvance(String(applyBps(subtotal as Paisa, p.advance_value as Bps)));
            }}>
              <option value="">Select Plan...</option>
              {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            {selectedPlan && (
              <div className={styles.planInfo}>
                <span className={styles.planInfoLabel}>Duration</span>
                <span className={styles.planInfoValue}>{selectedPlan.installments_count ?? '—'} months</span>
                <span className={styles.planInfoLabel}>Advance</span>
                <span className={styles.planInfoValue}>
                  <input type="number" value={advance} onChange={e => onAdvance(e.target.value)}
                    style={{ width: '100%', fontSize: '11px', border: '1px solid var(--color-gray-300)', padding: '2px 4px', borderRadius: '2px' }} />
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className={styles.proceedSection}>
        <button className={styles.proceedBtn} disabled={proceedDisabled} onClick={onProceed}>
          {items.length === 0 ? 'Add items to proceed' : (
            <>Proceed — <MoneyDisplay amount={subtotal} size="sm" /></>
          )}
        </button>
      </div>
    </div>
  );
}

/* ── Main SalesPage ── */

export function SalesPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();
  const { settings } = useContext(AppContext);

  const { data: apiCategories } = useQuery<Category[]>('/api/categories');
  const categories = (Array.isArray(apiCategories) ? apiCategories : []).filter(c => !c.parent_id);

  const { data: apiPlans } = useQuery<PlanTemplate[]>('/api/installments/templates');
  const plans = Array.isArray(apiPlans) ? apiPlans : [];

  const [catFilter, setCatFilter] = useState('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [items, dispatch] = useReducer(invoiceReducer, []);
  const [saleType, setSaleType] = useState<'cash' | 'credit' | 'installment'>('cash');
  const [selectedPlan, setSelectedPlan] = useState<PlanTemplate | null>(null);
  const [advance, setAdvance] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const [heldInvoices, setHeldInvoices] = useState<HeldInvoice[]>(loadHeld);
  const [showHoldMenu, setShowHoldMenu] = useState(false);
  const [completedSaleNo, setCompletedSaleNo] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);

  const subtotal = items.reduce(
    (sum, i) => addMoney(sum, mulMoney(i.unit_sale_price as Paisa, i.quantity)),
    ZERO_PAISA,
  );

  const categoryId = catFilter === 'all' ? undefined : catFilter;

  function resetInvoice() {
    setCustomer(null);
    dispatch({ type: 'CLEAR' });
    setSaleType('cash');
    setSelectedPlan(null);
    setAdvance('');
  }

  function holdInvoice() {
    if (items.length === 0) { addToast('warning', 'Nothing to hold'); return; }
    const held: HeldInvoice = {
      id: String(Date.now()), customer, items, sale_type: saleType, held_at: new Date().toISOString(),
    };
    const updated = [...heldInvoices, held];
    setHeldInvoices(updated);
    saveHeld(updated);
    resetInvoice();
    addToast('success', 'Invoice held');
  }

  function recallInvoice(held: HeldInvoice) {
    if (items.length > 0) holdInvoice();
    setCustomer(held.customer);
    dispatch({ type: 'REPLACE', items: held.items });
    setSaleType(held.sale_type);
    const updated = heldInvoices.filter(h => h.id !== held.id);
    setHeldInvoices(updated);
    saveHeld(updated);
    setShowHoldMenu(false);
  }

  async function completeSale(payload: {
    paymentMethod: string; amountTendered: number; transactionRef: string;
    saleType: string; customerId?: string; planTemplateId?: string;
    advanceAmount?: number; dueDate?: string; guarantorName?: string; guarantorPhone?: string;
  }) {
    try {
      const result = await api.post<{ id: string; saleNo: string }>('/api/sales', {
        customerId: payload.customerId ?? customer?.id ?? null,
        saleType: payload.saleType,
        saleDate: new Date().toISOString().slice(0, 10),
        planTemplateId: payload.planTemplateId ?? null,
        advanceAmount: payload.advanceAmount ?? 0,
        notes: null,
        items: items.map(i => ({
          productId: i.product_id,
          quantity: i.quantity,
          unitCashPrice: i.unit_sale_price,
          unitSalePrice: i.unit_sale_price,
          unitCost: 0,
          lineDiscount: 0,
        })),
      });
      setCompletedSaleNo(result.saleNo);
      setCheckout(false);
      setReceipt(true);
    } catch {
      addToast('error', 'Sale failed — check the connection and try again');
    }
  }

  /* Keyboard shortcut: Ctrl+F focuses toolbar search */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'f') { e.preventDefault(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <div className={styles.salesPage}>
      <Toolbar
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search products... (Ctrl+F)"
        actions={[
          { label: '+ New Sale', accent: true, onClick: resetInvoice, mobileHidden: true },
          {
            label: heldInvoices.length > 0 ? `Hold (${heldInvoices.length})` : 'Hold',
            onClick: holdInvoice,
            disabled: items.length === 0,
            mobileHidden: true,
          },
          {
            label: 'Recall',
            onClick: () => setShowHoldMenu(v => !v),
            disabled: heldInvoices.length === 0,
            mobileHidden: true,
          },
          { label: 'Returns', onClick: () => navigate('/sales/returns'), mobileHidden: true },
        ]}
      />

      <CategoryTabs categories={categories} selected={catFilter} onChange={setCatFilter} />

      <div className={styles.body}>
        <div className={styles.productArea} style={{ display: 'flex', flexDirection: 'column', padding: '12px 0 0 0' }}>
          <VirtualProductGrid
            categoryId={categoryId}
            search={debouncedSearch}
            onProductClick={setSelectedProduct}
          />
        </div>

        <div className={`${styles.cartDrawer} ${cartOpen ? styles.cartDrawerOpen : ''}`}>
          {cartOpen && <div className={styles.cartBackdrop} onClick={() => setCartOpen(false)} />}
          <InvoicePanel
            customer={customer}
            onCustomerSelect={setCustomer}
            onCustomerDeselect={() => setCustomer(null)}
            items={items}
            dispatch={dispatch}
            saleType={saleType}
            onSaleType={t => { setSaleType(t); setSelectedPlan(null); }}
            plans={plans}
            selectedPlan={selectedPlan}
            onPlanSelect={setSelectedPlan}
            advance={advance}
            onAdvance={setAdvance}
            subtotal={subtotal}
            onProceed={() => { setCheckout(true); setCartOpen(false); }}
          />
        </div>
      </div>

      <button
        className={styles.cartFab}
        onClick={() => setCartOpen(o => !o)}
        aria-label={cartOpen ? 'Hide cart' : 'Show cart'}
      >
        <span className={styles.cartFabIcon}>{cartOpen ? '✕' : '🛒'}</span>
        {items.length > 0 && !cartOpen && (
          <span className={styles.cartFabBadge}>{items.length}</span>
        )}
      </button>

      {/* Recall dropdown */}
      {showHoldMenu && heldInvoices.length > 0 && (
        <div style={{
          position: 'fixed', top: '60px', left: '200px', zIndex: 200,
          background: 'var(--color-white)', border: '1px solid var(--color-gray-300)',
          boxShadow: '0 4px 8px rgba(0,0,0,0.12)', minWidth: '240px',
        }}>
          {heldInvoices.map(h => (
            <div key={h.id} onClick={() => recallInvoice(h)}
              style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--color-gray-100)', fontSize: '12px' }}
              onMouseEnter={e => (e.currentTarget.style.background = 'var(--color-primary-light)')}
              onMouseLeave={e => (e.currentTarget.style.background = '')}
            >
              <div style={{ fontWeight: 600 }}>{h.customer?.full_name ?? 'Walk-in'}</div>
              <div style={{ fontSize: '11px', color: 'var(--color-gray-500)' }}>
                {h.items.length} items · <MoneyDisplay amount={h.items.reduce((s, i) => s + i.unit_sale_price * i.quantity, 0)} size="sm" />
              </div>
            </div>
          ))}
        </div>
      )}

      <ProductDetailModal
        product={selectedProduct ? {
          id: selectedProduct.id,
          model_code: selectedProduct.model_code,
          name: selectedProduct.name,
          cash_price: selectedProduct.cash_price,
          qty_on_hand: selectedProduct.qty_on_hand,
          image_filename: selectedProduct.image_filename ?? null,
          thumbnail_url: selectedProduct.thumbnail_url ?? null,
          specs: selectedProduct.specs,
        } : null}
        onClose={() => setSelectedProduct(null)}
        onAdd={(_p, qty) => {
          if (selectedProduct) {
            dispatch({ type: 'ADD', product: selectedProduct, qty });
          }
        }}
      />

      <CheckoutDialog
        open={checkout}
        onClose={() => setCheckout(false)}
        items={items}
        customers={customer ? [customer] : []}
        planTemplates={plans}
        selectedCustomer={customer}
        subtotal={subtotal}
        currencySymbol={settings.currency_symbol ?? 'Rs'}
        onComplete={completeSale}
      />

      <Modal open={receipt} onClose={() => { setReceipt(false); setCompletedSaleNo(null); resetInvoice(); }} title="Sale Complete" size="sm">
        <div className={styles.receiptBody}>
          <div className={styles.receiptIcon}>✓</div>
          <div className={styles.receiptTitle}>Sale Recorded</div>
          <div className={styles.receiptSub}><MoneyDisplay amount={subtotal} size="md" /></div>
          <div className={styles.receiptActions}>
            <Button variant="secondary" onClick={() => {
              const now = new Date();
              const dateStr = `${now.getDate()}/${now.getMonth()+1}/${now.getFullYear()} ${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}`;
              const itemLines = items.map(i => {
                const name = i.product_name.length > 28 ? i.product_name.slice(0,28) : i.product_name;
                const amt = `Rs ${Math.round(i.unit_sale_price * i.quantity / 100).toLocaleString('en-PK')}`;
                return `${name}\n  x${i.quantity}${' '.repeat(Math.max(1, 44 - amt.length - 2 - String(i.quantity).length))}${amt}`;
              }).join('\n');
              const totalRs = `Rs ${Math.round(subtotal / 100).toLocaleString('en-PK')}`;
              const html = `<!DOCTYPE html><html><head><style>
@page{size:80mm auto;margin:2mm}
body{font-family:'Courier New',monospace;font-size:11px;width:48ch;margin:0 auto;line-height:1.4}
.c{text-align:center} .r{text-align:right} hr{border:none;border-top:1px dashed #000}
</style></head><body>
<div class="c"><b>DAWLANCE FRANCHISE</b></div>
<div class="c" style="font-size:9px">Inventory Management System</div>
<hr/>
<div>Sale No: <b>${completedSaleNo ?? ''}</b></div>
<div>Date: ${dateStr}</div>
${customer ? `<div>Customer: ${customer.full_name}</div><div>Phone: ${customer.phone}</div>` : '<div>Walk-in Customer</div>'}
<hr/>
<pre style="margin:0">${itemLines}</pre>
<hr/>
<div class="r"><b>Total: ${totalRs}</b></div>
<hr/>
<div class="c" style="font-size:9px;margin-top:4px">Thank you for your purchase!</div>
</body></html>`;
              if (window.electronAPI?.printReceipt) {
                window.electronAPI.printReceipt(html).catch(() => {});
              } else {
                const w = window.open('', '_blank', 'width=320,height=600');
                if (w) { w.document.write(html); w.document.close(); w.focus(); w.print(); }
              }
            }}>
              Print Receipt
            </Button>
            <Button onClick={() => { setReceipt(false); resetInvoice(); }}>New Sale</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
