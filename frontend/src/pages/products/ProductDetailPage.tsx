import { useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/base/Badge.js';
import { Button } from '@/components/base/Button.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { ProductGallery } from '@/components/sales/ProductGallery.js';
import { useQuery } from '@/hooks/useQuery.js';
import { getProductImagePath } from '@/utils/getAssetPath.js';
import { formatMoney } from '@/utils/format.js';
import { attrChips, galleryImages, parseSpecs, resizeCloud, type CatalogInfo } from '@/utils/catalog.js';

interface Product {
  id: string;
  model_code: string;
  name: string;
  category_id: string;
  category_name: string;
  subcategory_name?: string;
  brand?: string;
  product_type?: string | null;
  capacity?: string | null;
  inverter_type?: string | null;
  cash_price: number;
  credit_price?: number | null;
  original_price?: number | null;
  cost_price: number;
  is_serialized: number;
  is_active: number;
  description?: string | null;
  image_filename?: string | null;
  thumbnail_url?: string | null;
  qty_on_hand: number;
  specs?: Record<string, string> | string | null;
  warranty?: string | null;
  warranty_months?: number;
  card_discount?: string | null;
  url?: string | null;
  catalog?: CatalogInfo | null;
}

interface ProductsPage {
  products: Array<{
    id: string; name: string; model_code: string; category_id: string;
    cash_price: number; qty_on_hand: number;
    image_filename?: string | null; thumbnail_url?: string | null;
  }>;
  pagination: { total: number };
}

function similarity(a: Product, b: { name: string; category_id: string }): number {
  let score = 0;
  if (a.category_id === b.category_id) score += 3;
  const aWords = a.name.toLowerCase().split(/\s+/);
  const bWords = b.name.toLowerCase().split(/\s+/);
  for (const w of aWords) {
    if (w.length > 2 && bWords.some(bw => bw.includes(w) || w.includes(bw))) score += 1;
  }
  return score;
}

const labelStyle = { color: 'var(--color-gray-600)', fontWeight: 500 } as const;

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data: product, loading, error, refetch } = useQuery<Product>(
    id ? `/api/products/${id}?include_stock=1` : null,
  );
  const { data: allProducts } = useQuery<ProductsPage>('/api/products?limit=100');

  const recommended = useMemo(() => {
    if (!product || !allProducts?.products) return [];
    return allProducts.products
      .filter(p => p.id !== product.id && p.qty_on_hand > 0)
      .map(p => ({ ...p, score: similarity(product, p) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }, [product, allProducts]);

  if (loading) {
    return (
      <div style={{ padding: 24, fontSize: 13, color: 'var(--color-gray-500)' }}>Loading product...</div>
    );
  }

  if (error || !product) {
    return (
      <div style={{ padding: 24 }}>
        <div style={{ fontSize: 13, color: 'var(--color-error)' }}>
          Could not load product.{' '}
          <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>Retry</button>
        </div>
      </div>
    );
  }

  const catalog = product.catalog ?? null;
  const stock = product.qty_on_hand ?? 0;
  const images = galleryImages(product.thumbnail_url, catalog);
  const chips = catalog ? [...(catalog.colour ? [catalog.colour] : []), ...attrChips(catalog.attrs)] : [];

  // Specs: the Dawlance groups when we have the catalog, otherwise group by keyword
  const specSections: Array<{ title: string; entries: [string, string][] }> = [];
  if (catalog && catalog.specs.length > 0) {
    for (const s of catalog.specs) {
      specSections.push({ title: s.section, entries: s.items.map(i => [i.label, i.value] as [string, string]) });
    }
  } else {
    const dimensionKeys = /width|depth|height|cm|inch|in\b/i;
    const featureKeys = /inverter|lvs|hybrid|cooling|technology/i;
    const designKeys = /color|door|handle|control|type|position|material/i;
    const interiorKeys = /shelf|led|pocket|crisper|tray|interior/i;
    const energyKeys = /voltage|frequency|energy|climate|watt|power/i;
    const sections: Record<string, [string, string][]> = { Dimensions: [], Features: [], Design: [], Interior: [], Energy: [], Other: [] };
    for (const [k, v] of parseSpecs(product.specs)) {
      if (dimensionKeys.test(k)) sections['Dimensions']!.push([k, v]);
      else if (featureKeys.test(k)) sections['Features']!.push([k, v]);
      else if (designKeys.test(k)) sections['Design']!.push([k, v]);
      else if (interiorKeys.test(k)) sections['Interior']!.push([k, v]);
      else if (energyKeys.test(k)) sections['Energy']!.push([k, v]);
      else sections['Other']!.push([k, v]);
    }
    for (const [title, entries] of Object.entries(sections)) {
      if (entries.length > 0) specSections.push({ title, entries });
    }
  }

  const listPrice = catalog?.list_price ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-gray-50)' }}>
      {/* Top bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--color-white)', borderBottom: '1px solid var(--color-gray-200)', flexShrink: 0 }}>
        <button onClick={() => navigate('/products')} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: 'var(--color-gray-700)', padding: '0 4px' }}>←</button>
        <span style={{ fontWeight: 700, fontSize: 15 }}>Product Details</span>
        <span style={{ flex: 1 }} />
        <Button size="toolbar" variant="secondary" onClick={() => navigate(`/products/${id}/edit`)}>Edit Product</Button>
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: 16 }}>
        {/* Main product info */}
        <div style={{ display: 'flex', gap: 24, background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: 20, marginBottom: 16 }}>
          {/* Photos */}
          <div style={{ width: 340, minWidth: 340, height: 420, border: '1px solid var(--color-gray-200)', background: 'var(--color-gray-50)', padding: 12, boxSizing: 'border-box' }}>
            <ProductGallery
              images={images}
              placeholder={getProductImagePath(product.image_filename ?? null)}
              alt={product.name}
            />
          </div>

          {/* Details */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: 'var(--color-gray-500)', marginBottom: 4 }}>
              {[product.category_name, product.product_type].filter(Boolean).join(' › ')}
            </div>

            <h1 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 2px', lineHeight: 1.3 }}>{product.name}</h1>
            <div style={{ fontSize: 13, color: 'var(--color-gray-500)', marginBottom: 10, fontFamily: 'monospace' }}>{product.model_code}</div>

            {/* Badges row */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              {catalog
                ? chips.map(c => <Badge key={c} variant="default">{c}</Badge>)
                : (<>
                    {product.inverter_type && (
                      <Badge variant={product.inverter_type === 'Inverter' ? 'success' : 'default'}>{product.inverter_type}</Badge>
                    )}
                    {product.capacity && <Badge variant="info">{product.capacity}</Badge>}
                  </>)}
              {stock === 0
                ? <Badge variant="error">Out of Stock</Badge>
                : stock <= 5
                ? <Badge variant="warning">Low Stock ({stock})</Badge>
                : <Badge variant="success">In Stock ({stock})</Badge>}
            </div>

            {/* Price */}
            <div style={{ marginBottom: 12 }}>
              {product.original_price && product.original_price > product.cash_price && (
                <div style={{ fontSize: 13, color: 'var(--color-gray-500)', textDecoration: 'line-through' }}>
                  {formatMoney(product.original_price)}
                </div>
              )}
              <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--color-primary)' }}>
                {formatMoney(product.cash_price)}
              </div>
              {listPrice != null && listPrice !== product.cash_price && (
                <div style={{ fontSize: 12, color: 'var(--color-gray-500)', marginTop: 2 }}>
                  Dawlance list price: {formatMoney(listPrice)}
                </div>
              )}
              {product.card_discount && (
                <div style={{ fontSize: 12, color: 'var(--color-success)', marginTop: 2 }}>
                  🏷 {product.card_discount}
                </div>
              )}
            </div>

            {/* Key fields grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', rowGap: 7, fontSize: 14, marginBottom: 16 }}>
              {product.credit_price != null && product.credit_price > 0 && (<>
                <span style={labelStyle}>Credit Price</span>
                <span><MoneyDisplay amount={product.credit_price} /></span>
              </>)}
              <span style={labelStyle}>Cost Price</span>
              <span><MoneyDisplay amount={product.cost_price} /></span>
              <span style={labelStyle}>Serialized</span>
              <span>{product.is_serialized ? 'Yes (tracked by serial)' : 'No'}</span>
              <span style={labelStyle}>Status</span>
              <span><Badge variant={product.is_active ? 'success' : 'error'}>{product.is_active ? 'Active' : 'Inactive'}</Badge></span>
              {product.warranty && (<>
                <span style={labelStyle}>Warranty</span>
                <span style={{ color: 'var(--color-success)', fontWeight: 500 }}>✓ {product.warranty}</span>
              </>)}
              {!product.warranty && product.warranty_months != null && product.warranty_months > 0 && (<>
                <span style={labelStyle}>Warranty</span>
                <span>{product.warranty_months} months</span>
              </>)}
              {product.url && (<>
                <span style={labelStyle}>Website</span>
                <a href={product.url} target="_blank" rel="noreferrer" style={{ color: 'var(--color-primary)', fontSize: 12 }}>View on Dawlance.com.pk ↗</a>
              </>)}
            </div>

            {product.description && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-gray-500)', marginBottom: 6 }}>Description</div>
                <div style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--color-gray-700)' }}>{product.description}</div>
              </div>
            )}

            {/* Sectioned specs */}
            {specSections.length > 0 && (
              <div>
                {specSections.map(section => (
                  <div key={section.title} style={{ marginBottom: 14 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--color-gray-500)', marginBottom: 6, paddingBottom: 4, borderBottom: '1px solid var(--color-gray-100)' }}>
                      {section.title}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 16px' }}>
                      {section.entries.map(([k, v]) => (
                        <div key={k} style={{ display: 'contents' }}>
                          <span style={{ fontSize: 13, color: 'var(--color-gray-600)', paddingTop: 3 }}>{k}</span>
                          <span style={{ fontSize: 13, fontWeight: 600, paddingTop: 3 }}>{v}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recommended Products */}
        {recommended.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Recommended Products</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
              {recommended.map(rp => (
                <div
                  key={rp.id}
                  onClick={() => navigate(`/products/${rp.id}`)}
                  style={{
                    background: 'var(--color-white)',
                    border: '1px solid var(--color-gray-200)',
                    cursor: 'pointer',
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                    transition: 'border-color 150ms',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--color-gray-400)')}
                  onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--color-gray-200)')}
                >
                  <img
                    src={rp.thumbnail_url ? resizeCloud(rp.thumbnail_url, 200) : getProductImagePath(rp.image_filename)}
                    alt={rp.name}
                    loading="lazy"
                    style={{ width: 100, height: 100, objectFit: 'contain' }}
                    onError={e => { (e.target as HTMLImageElement).src = getProductImagePath(null); }}
                  />
                  <div style={{ fontSize: 13, fontWeight: 600, textAlign: 'center', lineHeight: 1.3 }}>{rp.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--color-gray-500)' }}>{rp.model_code}</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-primary)' }}>
                    {formatMoney(rp.cash_price)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Proceed to sale button */}
        <div style={{ padding: '16px 0' }}>
          <button
            onClick={() => navigate(`/?productId=${product.id}`)}
            disabled={stock === 0}
            style={{
              width: '100%',
              padding: '14px 24px',
              fontSize: 16,
              fontWeight: 700,
              background: stock === 0 ? 'var(--color-gray-300)' : 'var(--color-black)',
              color: 'var(--color-white)',
              border: 'none',
              cursor: stock === 0 ? 'not-allowed' : 'pointer',
              letterSpacing: '0.5px',
            }}
          >
            {stock === 0 ? 'OUT OF STOCK' : 'PROCEED TO SALE'}
          </button>
        </div>
      </div>
    </div>
  );
}
