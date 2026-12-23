import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Input } from '@/components/base/Input.js';
import { Select } from '@/components/base/Select.js';
import { Button } from '@/components/base/Button.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';

type Step = 'customer' | 'items' | 'confirm';

interface WizardItem {
  product_id: string;
  product_name: string;
  unit_sale_price: number;
  unit_cost: number;
  quantity: number;
}

interface CustomerRow { id: string; customer_no: string; full_name: string; phone: string; }
interface ProductRow { id: string; name: string; sku: string; category_name: string; price_paisa: number | null; }
interface PlanTemplate { id: string; name: string; sale_type: string; installments_count: number | null; advance_value: number; advance_type: string; }

const STEPS: Step[] = ['customer', 'items', 'confirm'];
const STEP_LABELS: Record<Step, string> = { customer: '1. Customer', items: '2. Items', confirm: '3. Confirm' };

export function SaleWizardPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const api = useApi();
  const { addToast } = useToast();

  const [step, setStep] = useState<Step>('customer');
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [saleType, setSaleType] = useState<'cash' | 'credit' | 'installment'>('cash');
  const [planTemplateId, setPlanTemplateId] = useState('');
  const [advancePaisa, setAdvancePaisa] = useState(0);
  const [items, setItems] = useState<WizardItem[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { data: customers } = useQuery<CustomerRow[]>(`/api/customers?q=${encodeURIComponent(customerSearch)}`);
  const { data: productsRaw } = useQuery<ProductRow[] | { products: ProductRow[] }>('/api/products');
  const { data: templates } = useQuery<PlanTemplate[]>('/api/installments/templates');

  // /api/products without page param returns plain array; with pagination returns { products, pagination }
  const products = Array.isArray(productsRaw) ? productsRaw : (productsRaw as { products: ProductRow[] })?.products ?? [];

  const totalPayable = items.reduce((sum, i) => sum + i.unit_sale_price * i.quantity, 0);

  // Auto-add product from URL param (from ProductDetailPage "Proceed to Sale")
  useEffect(() => {
    const productId = searchParams.get('productId');
    if (productId && products.length > 0) {
      const prod = products.find(p => p.id === productId);
      if (prod && !items.some(i => i.product_id === productId)) {
        setItems(prev => [...prev, {
          product_id: prod.id,
          product_name: prod.name,
          unit_sale_price: prod.price_paisa ?? 0,
          unit_cost: prod.price_paisa ?? 0,
          quantity: 1,
        }]);
        setStep('customer');
      }
    }
  }, [searchParams, products]);

  function addItem() {
    const first = products[0];
    if (!first) return;
    setItems(prev => [...prev, {
      product_id: first.id,
      product_name: first.name,
      unit_sale_price: first.price_paisa ?? 0,
      unit_cost: first.price_paisa ?? 0,
      quantity: 1,
    }]);
  }

  function updateItemProduct(idx: number, productId: string) {
    const prod = products.find(p => p.id === productId);
    if (!prod) return;
    setItems(prev => prev.map((it, i) => i === idx ? {
      ...it,
      product_id: prod.id,
      product_name: prod.name,
      unit_sale_price: prod.price_paisa ?? 0,
      unit_cost: prod.price_paisa ?? 0,
    } : it));
  }

  function removeItem(idx: number) { setItems(prev => prev.filter((_, i) => i !== idx)); }

  async function handleSubmit() {
    if (!customerId) { addToast('error', 'Select a customer'); return; }
    if (items.length === 0) { addToast('error', 'Add at least one item'); return; }
    if (saleType === 'installment' && !planTemplateId) { addToast('error', 'Select an installment plan'); return; }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        customer_id: customerId,
        sale_type: saleType,
        sale_date: new Date().toISOString().slice(0, 10),
        notes: notes || undefined,
        items: items.map(i => ({
          product_id: i.product_id,
          quantity: i.quantity,
          unit_sale_price: i.unit_sale_price,
          unit_cash_price: i.unit_sale_price,
          unit_cost: i.unit_cost,
        })),
      };
      if (saleType === 'installment') {
        payload['plan_template_id'] = planTemplateId;
        payload['advance_paisa'] = advancePaisa;
      }

      const result = await api.post<{ id: string }>('/api/sales', payload);
      addToast('success', 'Sale created successfully');
      if (result) navigate(`/sales/${result.id}`);
    } catch (err) {
      addToast('error', (err as Error).message || 'Failed to create sale');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedCustomer = (Array.isArray(customers) ? customers : []).find(c => c.id === customerId);
  const selectedTemplate = (Array.isArray(templates) ? templates : []).find(t => t.id === planTemplateId);

  const stepActions = {
    customer: [
      { label: 'Cancel', onClick: () => navigate('/sales') },
      { label: 'Next: Add Items →', primary: true, disabled: !customerId, onClick: () => setStep('items') },
    ],
    items: [
      { label: '← Back', onClick: () => setStep('customer') },
      { label: '+ Add Item', onClick: addItem },
      { label: 'Next: Confirm →', primary: true, disabled: items.length === 0, onClick: () => setStep('confirm') },
    ],
    confirm: [
      { label: '← Back', onClick: () => setStep('items') },
      { label: submitting ? 'Creating...' : 'Complete Sale', primary: true, disabled: submitting, onClick: handleSubmit },
    ],
  };

  return (
    <FormLayout actions={stepActions[step]}>
      {/* Step indicator */}
      <div style={{ display: 'flex', gap: '0', marginBottom: '16px' }}>
        {STEPS.map((s, idx) => (
          <div key={s} style={{
            padding: '6px 18px', fontSize: '11px', fontWeight: 600,
            background: step === s ? 'var(--color-primary)' : idx < STEPS.indexOf(step) ? 'var(--color-gray-700)' : 'var(--color-gray-200)',
            color: step === s || idx < STEPS.indexOf(step) ? 'var(--color-white)' : 'var(--color-gray-600)',
            cursor: idx <= STEPS.indexOf(step) ? 'pointer' : 'default',
            borderRight: '1px solid rgba(255,255,255,0.2)',
          }} onClick={() => { if (idx <= STEPS.indexOf(step)) setStep(s); }}>
            {STEP_LABELS[s]}
          </div>
        ))}
      </div>

      {/* Step 1: Customer */}
      {step === 'customer' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '460px' }}>
          <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <Select label="Sale Type" value={saleType} onChange={e => setSaleType(e.target.value as typeof saleType)}>
              {Object.entries(SALE_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Input
              label="Search Customer"
              placeholder="Name or phone..."
              value={customerSearch}
              onChange={e => setCustomerSearch(e.target.value)}
            />
            <Select label="Customer" value={customerId} onChange={e => setCustomerId(e.target.value)}>
              <option value="">Select customer...</option>
              {(Array.isArray(customers) ? customers : []).map(c => (
                <option key={c.id} value={c.id}>{c.full_name} — {c.phone || c.customer_no}</option>
              ))}
            </Select>
            {saleType === 'installment' && (
              <>
                <Select label="Installment Plan" value={planTemplateId} onChange={e => setPlanTemplateId(e.target.value)}>
                  <option value="">Select plan...</option>
                  {(Array.isArray(templates) ? templates : []).map(t => <option key={t.id} value={t.id}>{t.name}{t.installments_count ? ` (${t.installments_count} months)` : ''}</option>)}
                </Select>
                <Input
                  label="Advance Payment (PKR)"
                  type="number"
                  min="0"
                  value={advancePaisa / 100}
                  onChange={e => setAdvancePaisa(Math.round(Number(e.target.value) * 100))}
                />
              </>
            )}
          </div>
          {selectedCustomer && (
            <div style={{ background: 'var(--color-gray-50)', border: '1px solid var(--color-gray-200)', padding: '8px 12px', fontSize: '11px', color: 'var(--color-gray-600)' }}>
              Selected: <strong>{selectedCustomer.full_name}</strong> · {selectedCustomer.phone} · {selectedCustomer.customer_no}
            </div>
          )}
        </div>
      )}

      {/* Step 2: Items */}
      {step === 'items' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxWidth: '640px' }}>
          {items.map((item, idx) => (
            <div key={idx} style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '10px' }}>
              <div style={{ flex: 1 }}>
                <Select label="Product" value={item.product_id} onChange={e => updateItemProduct(idx, e.target.value)}>
                  {products.map(p => (
                    <option key={p.id} value={p.id}>{p.name}{p.price_paisa ? ` — PKR ${(p.price_paisa / 100).toLocaleString()}` : ''}</option>
                  ))}
                </Select>
              </div>
              <div style={{ width: '75px' }}>
                <Input
                  label="Qty"
                  type="number"
                  min="1"
                  value={item.quantity}
                  onChange={e => setItems(prev => prev.map((it, i) => i === idx ? { ...it, quantity: Math.max(1, Number(e.target.value)) } : it))}
                />
              </div>
              <div style={{ width: '110px' }}>
                <Input
                  label="Price (PKR)"
                  type="number"
                  min="0"
                  value={item.unit_sale_price / 100}
                  onChange={e => setItems(prev => prev.map((it, i) => i === idx ? { ...it, unit_sale_price: Math.round(Number(e.target.value) * 100) } : it))}
                />
              </div>
              <Button variant="danger" size="toolbar" onClick={() => removeItem(idx)}>✕</Button>
            </div>
          ))}
          {items.length === 0 && (
            <div style={{ padding: '24px', color: 'var(--color-gray-400)', fontSize: '12px', textAlign: 'center', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
              No items added. Click "+ Add Item" above.
            </div>
          )}
          {items.length > 0 && (
            <div style={{ padding: '8px 10px', background: 'var(--color-gray-50)', border: '1px solid var(--color-gray-200)', display: 'flex', justifyContent: 'flex-end', gap: '8px', fontSize: '12px', fontWeight: 600 }}>
              <span>Total:</span>
              <MoneyDisplay amount={totalPayable} size="md" />
            </div>
          )}
        </div>
      )}

      {/* Step 3: Confirm */}
      {step === 'confirm' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '460px' }}>
          <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '14px' }}>
            <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-gray-500)', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Sale Summary</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <tbody>
                <tr><td style={{ color: 'var(--color-gray-500)', padding: '3px 0', width: '110px' }}>Customer</td><td style={{ fontWeight: 600 }}>{selectedCustomer?.full_name ?? customerId}</td></tr>
                <tr><td style={{ color: 'var(--color-gray-500)', padding: '3px 0' }}>Sale Type</td><td>{SALE_TYPE_LABELS[saleType]}</td></tr>
                {selectedTemplate && <tr><td style={{ color: 'var(--color-gray-500)', padding: '3px 0' }}>Plan</td><td>{selectedTemplate.name}</td></tr>}
                {saleType === 'installment' && advancePaisa > 0 && <tr><td style={{ color: 'var(--color-gray-500)', padding: '3px 0' }}>Advance</td><td><MoneyDisplay amount={advancePaisa} size="sm" /></td></tr>}
                <tr><td style={{ color: 'var(--color-gray-500)', padding: '3px 0' }}>Items</td><td>{items.length} item{items.length !== 1 ? 's' : ''}</td></tr>
                <tr style={{ borderTop: '1px solid var(--color-gray-200)' }}>
                  <td style={{ color: 'var(--color-gray-500)', padding: '6px 0 3px' }}>Total</td>
                  <td style={{ fontWeight: 700, fontSize: '14px', paddingTop: '6px' }}><MoneyDisplay amount={totalPayable} size="md" /></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '10px 14px', fontSize: '12px' }}>
            <div style={{ fontWeight: 600, marginBottom: '6px', color: 'var(--color-gray-600)' }}>Items</div>
            {items.map((item, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', borderBottom: idx < items.length - 1 ? '1px solid var(--color-gray-100)' : 'none' }}>
                <span>{item.product_name} × {item.quantity}</span>
                <MoneyDisplay amount={item.unit_sale_price * item.quantity} size="sm" />
              </div>
            ))}
          </div>
          <Input
            label="Notes (optional)"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Any notes about this sale..."
          />
        </div>
      )}
    </FormLayout>
  );
}
