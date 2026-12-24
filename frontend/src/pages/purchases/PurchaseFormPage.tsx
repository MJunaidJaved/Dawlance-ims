import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { mulMoney, paisa, parseRupeesToPaisa, sumPaisa } from '@dawlance/shared';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Input } from '@/components/base/Input.js';
import { Button } from '@/components/base/Button.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';
import { formatMoney, localToday } from '@/utils/format.js';

interface Supplier { id: string; name: string }
interface Product { id: string; name: string; model_code: string; is_serialized?: number; cost_price?: number }
interface Line { key: number; productId: string; qty: string; cost: string; serials: string }

let nextKey = 1;
const blank = (): Line => ({ key: nextKey++, productId: '', qty: '1', cost: '', serials: '' });

/** Receive stock from a supplier: every line adds to stock on hand (and creates serial-numbered units when given). */
export function PurchaseFormPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();
  const { data: suppliers } = useQuery<Supplier[]>('/api/suppliers');
  const { data: products } = useQuery<Product[]>('/api/products');
  const [supplierId, setSupplierId] = useState('');
  const [date, setDate] = useState(localToday());
  const [invoiceNo, setInvoiceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [saving, setSaving] = useState(false);
  // One id per form: a double click or a retried request is recorded once.
  const [attemptId] = useState(() => crypto.randomUUID());

  const productList = Array.isArray(products) ? products : [];
  const byId = useMemo(() => new Map(productList.map(p => [p.id, p])), [productList]);

  const parsed = lines.map(l => {
    const qty = Number.parseInt(l.qty, 10);
    const cost = parseRupeesToPaisa(l.cost);
    const serials = l.serials.split('\n').map(s => s.trim()).filter(Boolean);
    return { l, qty, cost, serials, product: byId.get(l.productId) };
  });
  const total = sumPaisa(parsed.map(p => (p.cost !== null && Number.isInteger(p.qty) && p.qty > 0 ? mulMoney(paisa(p.cost), p.qty) : 0)));

  function set(key: number, patch: Partial<Line>) { setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l))); }

  async function save() {
    if (!supplierId) { addToast('error', 'Choose the supplier'); return; }
    for (const p of parsed) {
      if (!p.l.productId) { addToast('error', 'Choose a product on every line'); return; }
      if (!Number.isInteger(p.qty) || p.qty < 1) { addToast('error', 'Quantity must be a whole number, at least 1'); return; }
      if (p.cost === null || p.cost === 0) { addToast('error', 'Enter the cost price (Rs) on every line'); return; }
      if (p.serials.length > 0 && p.serials.length !== p.qty) { addToast('error', `${p.product?.name ?? 'A product'}: ${p.serials.length} serial numbers for quantity ${p.qty}`); return; }
    }
    setSaving(true);
    try {
      const result = await api.post<{ id: string; purchaseNo: string }>('/api/purchases', {
        id: attemptId, supplierId, purchaseDate: date,
        supplierInvoiceNo: invoiceNo.trim() || undefined, notes: notes.trim() || undefined,
        items: parsed.map(p => ({ productId: p.l.productId, quantity: p.qty, unitCost: p.cost, ...(p.serials.length > 0 ? { serialNos: p.serials } : {}) })),
      });
      addToast('success', `Stock received (${result.purchaseNo})`);
      navigate('/purchases');
    } catch { /* the api layer shows why */ } finally { setSaving(false); }
  }

  return (
    <FormLayout actions={[
      { label: 'Cancel', onClick: () => navigate('/purchases') },
      { label: saving ? 'Saving…' : 'Receive Stock', primary: true, disabled: saving, onClick: save },
    ]}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 820, background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
          <label style={{ fontSize: 11 }}>Supplier
            <select value={supplierId} onChange={e => setSupplierId(e.target.value)} style={{ width: '100%', padding: 6, fontSize: 13 }}>
              <option value="">Select supplier…</option>
              {(Array.isArray(suppliers) ? suppliers : []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <Input label="Date received" type="date" value={date} onChange={e => setDate(e.target.value)} />
          <Input label="Supplier invoice no (optional)" value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} />
        </div>

        {parsed.map(({ l, product, serials }) => (
          <div key={l.key} style={{ border: '1px solid var(--color-gray-200)', padding: 8, display: 'grid', gridTemplateColumns: 'minmax(180px, 2fr) 70px 110px auto', gap: 8, alignItems: 'end' }}>
            <label style={{ fontSize: 11 }}>Product
              <select value={l.productId} onChange={e => { const p = byId.get(e.target.value); set(l.key, { productId: e.target.value, cost: p?.cost_price ? String(Math.floor(p.cost_price / 100)) : l.cost }); }} style={{ width: '100%', padding: 6, fontSize: 13 }}>
                <option value="">Select product…</option>
                {productList.map(p => <option key={p.id} value={p.id}>{p.model_code} — {p.name}</option>)}
              </select>
            </label>
            <Input label="Qty" inputMode="numeric" value={l.qty} onChange={e => set(l.key, { qty: e.target.value })} />
            <Input label="Cost each (Rs)" inputMode="decimal" value={l.cost} onChange={e => set(l.key, { cost: e.target.value })} />
            <Button variant="ghost" onClick={() => setLines(ls => (ls.length > 1 ? ls.filter(x => x.key !== l.key) : ls))} disabled={lines.length === 1}>Remove</Button>
            {product?.is_serialized ? (
              <label style={{ fontSize: 11, gridColumn: '1 / -1' }}>Serial numbers, one per line ({serials.length} of {Number.parseInt(l.qty, 10) || 0})
                <textarea value={l.serials} onChange={e => set(l.key, { serials: e.target.value })} rows={3} style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }} />
              </label>
            ) : null}
          </div>
        ))}
        <div><Button variant="secondary" onClick={() => setLines(ls => [...ls, blank()])}>+ Add another product</Button></div>
        <Input label="Notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} />
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'right' }}>Total: {formatMoney(total)}</div>
      </div>
    </FormLayout>
  );
}
