import { addDays, addMoney, applyBps, bps, divMoney, paisa, paisaToDecimal, parseRupeesToPaisa, subMoney } from '@dawlance/shared';
import { useState, useEffect } from 'react';
import { Spinner } from '@/components/base/Spinner.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { localToday } from '@/utils/format.js';
import { QuickCustomerModal } from './QuickCustomerModal.js';
import styles from './CheckoutDialog.module.css';

export interface InvoiceItem {
  key: string;
  product_id: string;
  product_name: string;
  model_code: string;
  unit_sale_price: number;
  quantity: number;
  serial_no?: string;
  is_serialized: boolean;
}

export interface Customer {
  id: string;
  full_name: string;
  phone: string;
  balance: number;
  customer_code: string;
}

export interface PlanTemplate {
  id: string;
  name: string;
  sale_type: string;
  pricing_method: string;
  markup_value: number;
  installments_count: number | null;
  advance_type: string;
  advance_value: number;
  guarantors_required: number;
  credit_days: number | null;
}

/** The smallest advance a plan asks for, in paisa (0 when it asks for none). */
export function planMinAdvance(plan: PlanTemplate, subtotal: number): number {
  if (plan.advance_type === 'percent') return applyBps(paisa(subtotal), bps(plan.advance_value));
  if (plan.advance_type === 'fixed') return plan.advance_value;
  return 0;
}

/**
 * What the customer will roughly pay, shown before the sale is saved. The server calculates the real figures from the
 * same plan; plans whose markup depends on more than these inputs show no estimate instead of a wrong one.
 */
export function planEstimate(plan: PlanTemplate, subtotal: number, advance: number): { markup: number; total: number; monthly: number } | null {
  const remaining = Math.max(0, subMoney(paisa(subtotal), paisa(advance)));
  const months = plan.installments_count ?? 0;
  let markup: number;
  if (plan.pricing_method === 'none') markup = 0;
  else if (plan.pricing_method === 'markup_total_pct') markup = applyBps(paisa(remaining), bps(plan.markup_value));
  else if (plan.pricing_method === 'markup_fixed_amount') markup = plan.markup_value;
  else return null;
  const total = addMoney(paisa(remaining), paisa(markup));
  return { markup, total, monthly: months > 0 ? divMoney(paisa(total), months) : 0 };
}

export type SaleMode = 'cash' | 'credit' | 'installment';

interface CompletePayload {
  saleType: SaleMode;
  paymentMethod: string;
  amountTendered: number;
  transactionRef: string;
  customerId?: string;
  planTemplateId?: string;
  advanceAmount?: number;
  dueDate?: string;
  guarantorName?: string;
  guarantorPhone?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  items: InvoiceItem[];
  planTemplates: PlanTemplate[];
  /** Days until a credit sale is due, from the credit plan (30 when there is none). */
  creditDays: number;
  selectedCustomer: Customer | null;
  subtotal: number;
  currencySymbol: string;
  /** Resolves when the sale is saved (or has failed); the dialog shows progress until then. */
  onComplete: (payload: CompletePayload) => Promise<void>;
  /** A customer added from inside the sale: the invoice keeps them selected. */
  onCustomerCreated: (c: Customer) => void;
}

const PAYMENT_METHODS = ['cash', 'bank_card', 'bank'] as const;

function formatRs(paisa: number) {
  return 'Rs ' + Math.round(paisa / 100).toLocaleString('en-PK');
}

/* ── Cash Form ── */
function CashForm({ subtotal, currencySymbol, onChange }: {
  subtotal: number;
  currencySymbol: string;
  onChange: (v: { method: string; tendered: number; txRef: string; valid: boolean }) => void;
}) {
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState(String(Math.floor(subtotal / 100)));
  const [txRef, setTxRef] = useState('');

  // Typed rupees -> exact paisa (no floats). Cash may be more than the total (change); online must be exact.
  const tenderedPaisa = parseRupeesToPaisa(tendered);
  const change = tenderedPaisa === null ? 0 : subMoney(paisa(tenderedPaisa), paisa(subtotal));
  const enough = tenderedPaisa !== null && change >= 0 && (method === 'cash' || change === 0);
  const valid = enough && (method === 'cash' || txRef.trim().length > 0);

  useEffect(() => {
    onChange({ method, tendered: tenderedPaisa ?? 0, txRef, valid });
  }, [method, tendered, txRef]);

  return (
    <div className={styles.formSection}>
      <div className={styles.totalBig}>{formatRs(subtotal)}</div>

      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Payment Method</label>
        <div className={styles.methodRadios}>
          {PAYMENT_METHODS.map(m => (
            <label key={m} className={`${styles.methodLabel} ${method === m ? styles.methodActive : ''}`}>
              <input type="radio" name="cashMethod" value={m} checked={method === m}
                onChange={() => setMethod(m)} />
              {m === 'cash' ? 'Cash' : m === 'bank_card' ? 'Card' : 'Bank Transfer'}
            </label>
          ))}
        </div>
      </div>

      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Amount Received ({currencySymbol})</label>
        <input className={styles.fieldInput} type="number" min={0}
          value={tendered} onChange={e => setTendered(e.target.value)} autoFocus />
      </div>

      {method !== 'cash' && (
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Transaction Reference</label>
          <input className={styles.fieldInput} type="text"
            value={txRef} onChange={e => setTxRef(e.target.value)}
            placeholder="Ref / cheque no." />
        </div>
      )}

      {method !== 'cash' && change > 0 && (
        <div className={styles.changeRow}><span>Online and card payments must be for the exact total</span></div>
      )}
      {method === 'cash' && change > 0 && (
        <div className={styles.changeRow}>
          <span>Change Due</span>
          <span className={styles.changeAmt}>{currencySymbol} {Math.floor(change / 100).toLocaleString('en-PK')}{change % 100 ? `.${String(change % 100).padStart(2, '0')}` : ''}</span>
        </div>
      )}
      {tenderedPaisa !== null && change < 0 && (
        <div className={styles.changeRow}><span>Short by</span><span className={styles.changeAmt}>{currencySymbol} {Math.ceil(-change / 100).toLocaleString('en-PK')}</span></div>
      )}
    </div>
  );
}

/* ── Credit Form ── */
function CreditForm({ subtotal, customers, selectedCustomer, justCreated, onNewCustomer, defaultDueDate, onChange }: {
  subtotal: number;
  customers: Customer[];
  selectedCustomer: Customer | null;
  justCreated: Customer | null;
  onNewCustomer: () => void;
  defaultDueDate: string;
  onChange: (v: {
    customerId: string; advanceAmount: number; method: string;
    txRef: string; dueDate: string; valid: boolean;
  }) => void;
}) {
  const [customer, setCustomer] = useState<Customer | null>(selectedCustomer);
  const [search, setSearch] = useState('');
  const [advance, setAdvance] = useState('0');
  const [txRef, setTxRef] = useState('');
  const [dueDate, setDueDate] = useState(defaultDueDate);

  useEffect(() => { if (justCreated) { setCustomer(justCreated); setSearch(''); } }, [justCreated]);

  // typed rupees -> exact paisa; an empty box means no advance
  const advParsed = advance.trim() === '' ? 0 : parseRupeesToPaisa(advance);
  const advNum = advParsed ?? 0;
  const remaining = subMoney(paisa(subtotal), paisa(advNum));
  const valid = !!customer && advParsed !== null && advNum <= subtotal;

  useEffect(() => {
    onChange({ customerId: customer?.id ?? '', advanceAmount: advNum, method: 'cash', txRef, dueDate, valid });
  }, [customer, advance, txRef, dueDate]);

  const filtered = customers.filter(c => !search ||
    c.full_name.toLowerCase().includes(search.toLowerCase()) ||
    c.phone.includes(search));

  return (
    <div className={styles.formSection}>
      <div className={styles.totalBig}>{formatRs(subtotal)}</div>

      {/* Customer search */}
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Customer — گاہک</label>
        {customer ? (
          <div className={styles.customerChip}>
            <div>
              <div className={styles.customerChipName}>{customer.full_name}</div>
              <div className={styles.customerChipPhone}>{customer.phone}</div>
              {customer.balance > 0 && (
                <div className={styles.balanceWarn}>
                  Outstanding: {formatRs(customer.balance)}
                </div>
              )}
            </div>
            <button className={styles.customerChipRemove} onClick={() => { setCustomer(null); setSearch(''); }}>×</button>
          </div>
        ) : (
          <>
            <input className={styles.fieldInput} placeholder="Search customer..."
              value={search} onChange={e => setSearch(e.target.value)} autoFocus />
            <button type="button" className={styles.newCustomerBtn} onClick={onNewCustomer}>+ New customer</button>
            {search && (
              <div className={styles.customerDropdown}>
                {filtered.length === 0
                  ? <div className={styles.customerDropdownEmpty}>No customers found</div>
                  : filtered.slice(0, 6).map(c => (
                    <div key={c.id} className={styles.customerDropdownItem}
                      onClick={() => { setCustomer(c); setSearch(''); }}>
                      <div className={styles.customerDropdownName}>{c.full_name}</div>
                      <div className={styles.customerDropdownMeta}>
                        {c.phone}
                        {c.balance > 0 && <span className={styles.balanceTag}>Bal: {formatRs(c.balance)}</span>}
                      </div>
                    </div>
                  ))
                }
              </div>
            )}
          </>
        )}
      </div>

      {/* Advance */}
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Advance Payment — پیشگی (optional)</label>
        <input className={styles.fieldInput} inputMode="decimal"
          value={advance} onChange={e => setAdvance(e.target.value)} />
        {advParsed === null && <div className={styles.balanceWarn}>Enter the advance in rupees, like 5000</div>}
        {advNum > subtotal && <div className={styles.balanceWarn}>The advance is more than the total</div>}
        {advNum > 0 && (
          <div className={styles.breakdownBox}>
            <div className={styles.breakdownRow}>
              <span>Paid now</span><span>{formatRs(advNum)}</span>
            </div>
            <div className={styles.breakdownRow}>
              <span>Credit — ادھار</span><span>{formatRs(Math.max(0, remaining))}</span>
            </div>
          </div>
        )}
      </div>

      {advNum > 0 && txRef !== undefined && (
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Transaction Reference (optional)</label>
          <input className={styles.fieldInput} type="text"
            value={txRef} onChange={e => setTxRef(e.target.value)} />
        </div>
      )}

      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Due Date — واجب الادا تاریخ (optional)</label>
        <input className={styles.fieldInput} type="date" value={dueDate}
          onChange={e => setDueDate(e.target.value)} />
      </div>
    </div>
  );
}

/* ── Installment Form ── */
function InstallmentForm({ subtotal, currencySymbol, customers, selectedCustomer, justCreated, onNewCustomer, planTemplates, onAddStandardPlans, onChange }: {
  subtotal: number;
  currencySymbol: string;
  customers: Customer[];
  selectedCustomer: Customer | null;
  justCreated: Customer | null;
  onNewCustomer: () => void;
  planTemplates: PlanTemplate[];
  onAddStandardPlans: () => void;
  onChange: (v: {
    customerId: string; planTemplateId: string; advanceAmount: number;
    method: string; txRef: string;
    guarantorName: string; guarantorPhone: string; valid: boolean;
  }) => void;
}) {
  const [customer, setCustomer] = useState<Customer | null>(selectedCustomer);
  const [search, setSearch] = useState('');
  // The first plan is pre-selected so a sale is one tap from ready; change it from the list.
  const [planId, setPlanId] = useState(planTemplates[0]?.id ?? '');
  const plan = planTemplates.find(p => p.id === planId) ?? null;
  const [advance, setAdvance] = useState('0');
  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');

  useEffect(() => { if (justCreated) { setCustomer(justCreated); setSearch(''); } }, [justCreated]);
  useEffect(() => { if (!plan && planTemplates[0]) setPlanId(planTemplates[0].id); }, [planTemplates]);

  const advParsed = advance.trim() === '' ? 0 : parseRupeesToPaisa(advance);
  const advNum = advParsed ?? 0;
  const minAdvance = plan ? planMinAdvance(plan, subtotal) : 0;
  const estimate = plan ? planEstimate(plan, subtotal, advNum) : null;
  const months = plan?.installments_count ?? 0;
  const needsGuarantor = (plan?.guarantors_required ?? 0) > 0;
  const advanceOk = advParsed !== null && advNum <= subtotal && advNum >= minAdvance;
  const valid = !!customer && !!plan && advanceOk && (!needsGuarantor || guarantorName.trim().length > 0);

  // choosing a plan fills in the advance that plan asks for
  useEffect(() => {
    if (plan) setAdvance(paisaToDecimal(planMinAdvance(plan, subtotal)).replace(/\.00$/, ''));
  }, [planId, subtotal]);

  useEffect(() => {
    onChange({ customerId: customer?.id ?? '', planTemplateId: plan?.id ?? '',
      advanceAmount: advNum, method: 'cash', txRef: '', guarantorName, guarantorPhone, valid });
  }, [customer, planId, advance, guarantorName, guarantorPhone, subtotal]);

  const filtered = customers.filter(c => !search ||
    c.full_name.toLowerCase().includes(search.toLowerCase()) ||
    c.phone.includes(search));

  return (
    <div className={styles.formSection}>
      {/* Customer */}
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Customer — گاہک</label>
        {customer ? (
          <div className={styles.customerChip}>
            <div>
              <div className={styles.customerChipName}>{customer.full_name}</div>
              <div className={styles.customerChipPhone}>{customer.phone}</div>
            </div>
            <button className={styles.customerChipRemove} onClick={() => { setCustomer(null); setSearch(''); }}>×</button>
          </div>
        ) : (
          <>
            <input className={styles.fieldInput} placeholder="Search customer..."
              value={search} onChange={e => setSearch(e.target.value)} autoFocus />
            <button type="button" className={styles.newCustomerBtn} onClick={onNewCustomer}>+ New customer</button>
            {search && (
              <div className={styles.customerDropdown}>
                {filtered.length === 0
                  ? <div className={styles.customerDropdownEmpty}>No customers found</div>
                  : filtered.slice(0, 6).map(c => (
                    <div key={c.id} className={styles.customerDropdownItem}
                      onClick={() => { setCustomer(c); setSearch(''); }}>
                      <div className={styles.customerDropdownName}>{c.full_name}</div>
                      <div className={styles.customerDropdownMeta}>{c.phone}</div>
                    </div>
                  ))
                }
              </div>
            )}
          </>
        )}
      </div>

      {/* Plan */}
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Installment Plan — قسط</label>
        {planTemplates.length === 0 ? (
          <div className={styles.balanceWarn}>
            There are no installment plans yet.{' '}
            <button type="button" className={styles.newCustomerBtn} onClick={onAddStandardPlans}>Add standard plans (3, 6, 12 months)</button>
          </div>
        ) : (
          <select className={styles.fieldInput} value={planId} onChange={e => setPlanId(e.target.value)}>
            {planTemplates.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
      </div>

      {/* Down payment */}
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Down Payment — پیشگی ({currencySymbol})</label>
        <input className={styles.fieldInput} inputMode="decimal"
          value={advance} onChange={e => setAdvance(e.target.value)} />
        {advParsed === null && <div className={styles.balanceWarn}>Enter the advance in rupees, like 5000</div>}
        {advParsed !== null && advNum < minAdvance && <div className={styles.balanceWarn}>This plan needs at least {formatRs(minAdvance)} down</div>}
        {advNum > subtotal && <div className={styles.balanceWarn}>The advance is more than the total</div>}
      </div>

      {/* Calc table */}
      {plan && estimate && (
        <div className={styles.calcBox}>
          <div className={styles.calcRow}><span>Product Total</span><span>{formatRs(subtotal)}</span></div>
          <div className={styles.calcRow}><span>Down Payment</span><span>– {formatRs(advNum)}</span></div>
          {estimate.markup > 0 && (
            <div className={styles.calcRow}><span>Markup</span><span>+ {formatRs(estimate.markup)}</span></div>
          )}
          <div className={`${styles.calcRow} ${styles.calcTotal}`}>
            <span>To pay in installments</span><span>{formatRs(estimate.total)}</span>
          </div>
          <div className={`${styles.calcRow} ${styles.calcMonthly}`}>
            <span>Monthly Installment (about) — ماہانہ قسط</span><span>{formatRs(estimate.monthly)} × {months}</span>
          </div>
        </div>
      )}

      {/* Guarantor */}
      {needsGuarantor && (
        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel}>Guarantor — ضامن (required)</label>
          <input className={styles.fieldInput} type="text" placeholder="Full name"
            value={guarantorName} onChange={e => setGuarantorName(e.target.value)} />
          <input className={styles.fieldInput} type="tel" placeholder="Phone"
            value={guarantorPhone} onChange={e => setGuarantorPhone(e.target.value)}
            style={{ marginTop: 4 }} />
        </div>
      )}
    </div>
  );
}

/* ── Main CheckoutDialog ── */
export function CheckoutDialog({
  open, onClose, items, planTemplates, creditDays, selectedCustomer,
  subtotal, currencySymbol, onComplete, onCustomerCreated,
}: Props) {
  const api = useApi();
  const { addToast } = useToast();
  const [mode, setMode] = useState<SaleMode>('cash');
  // true from the moment "Complete" is pressed until the server has answered: shows progress and blocks a second press
  const [busy, setBusy] = useState(false);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [justCreated, setJustCreated] = useState<Customer | null>(null);

  const [cashPayload, setCashPayload] = useState<{ method: string; tendered: number; txRef: string; valid: boolean } | null>(null);
  const [creditPayload, setCreditPayload] = useState<{ customerId: string; advanceAmount: number; method: string; txRef: string; dueDate: string; valid: boolean } | null>(null);
  const [installPayload, setInstallPayload] = useState<{ customerId: string; planTemplateId: string; advanceAmount: number; method: string; txRef: string; guarantorName: string; guarantorPhone: string; valid: boolean } | null>(null);

  // Every customer, so credit and installment sales can pick anyone (not just whoever was chosen on the invoice).
  const { data: allCustomers } = useQuery<Customer[]>(open ? '/api/customers' : null);
  const customers = (() => {
    const list = Array.isArray(allCustomers) ? allCustomers : [];
    const extra = [selectedCustomer, justCreated].filter((c): c is Customer => !!c && !list.some(x => x.id === c.id));
    return [...extra, ...list];
  })();

  if (!open) return null;

  const canComplete =
    mode === 'cash' ? (cashPayload?.valid ?? false) :
    mode === 'credit' ? (creditPayload?.valid ?? false) :
    (installPayload?.valid ?? false);

  async function handleComplete() {
    if (busy) return;
    let payload: CompletePayload | null = null;
    if (mode === 'cash' && cashPayload) {
      payload = { saleType: 'cash', paymentMethod: cashPayload.method, amountTendered: cashPayload.tendered, transactionRef: cashPayload.txRef };
    } else if (mode === 'credit' && creditPayload) {
      payload = { saleType: 'credit', paymentMethod: creditPayload.method, amountTendered: creditPayload.advanceAmount, transactionRef: creditPayload.txRef, customerId: creditPayload.customerId, dueDate: creditPayload.dueDate };
    } else if (mode === 'installment' && installPayload) {
      payload = { saleType: 'installment', paymentMethod: installPayload.method, amountTendered: installPayload.advanceAmount, transactionRef: installPayload.txRef, customerId: installPayload.customerId, planTemplateId: installPayload.planTemplateId, advanceAmount: installPayload.advanceAmount, guarantorName: installPayload.guarantorName, guarantorPhone: installPayload.guarantorPhone };
    }
    if (!payload) return;
    setBusy(true);
    try { await onComplete(payload); } finally { setBusy(false); }
  }

  async function addStandardPlans() {
    try {
      const r = await api.post<{ created: number }>('/api/plan-templates/defaults');
      addToast('success', r.created > 0 ? 'Standard plans added' : 'The standard plans are already there');
    } catch { /* the api layer shows why */ }
  }

  const btnLabel = mode === 'cash' ? 'Complete Cash Sale — نقد' : mode === 'credit' ? 'Create Credit Sale — ادھار' : 'Create Installment Plan — قسط';
  const installmentPlans = planTemplates.filter(p => p.sale_type === 'installment');
  const defaultDueDate = addDays(localToday(), creditDays);

  return (
    <div className={styles.backdrop} onClick={() => { if (!busy) onClose(); }}>
      <div className={styles.dialog} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className={styles.header}>
          <span>Checkout — رسید</span>
          <button className={styles.headerClose} onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className={styles.body}>
          {/* Summary */}
          <div className={styles.summary}>
            {items.map(i => (
              <div key={i.key} className={styles.summaryRow}>
                <span>{i.product_name} × {i.quantity}</span>
                <span>{formatRs(i.unit_sale_price * i.quantity)}</span>
              </div>
            ))}
            <div className={styles.summaryTotal}>
              <span>Total</span>
              <span>{formatRs(subtotal)}</span>
            </div>
          </div>

          {/* Mode selection */}
          <div className={styles.modeGrid}>
            <button
              className={`${styles.modeCard} ${mode === 'cash' ? styles.modeCardActive : ''}`}
              onClick={() => setMode('cash')} disabled={busy}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M2 10h20"/><circle cx="12" cy="14" r="2"/></svg>
              <div className={styles.modeLabel}>Cash Sale</div>
              <div className={styles.modeSubLabel}>نقد فروخت</div>
            </button>
            <button
              className={`${styles.modeCard} ${mode === 'credit' ? styles.modeCardActiveCr : ''}`}
              onClick={() => setMode('credit')} disabled={busy}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 11a3 3 0 1 0 6 0 3 3 0 0 0-6 0"/><path d="M17.5 17.5A9 9 0 1 1 6.5 6.5"/><path d="m20 4-6 6"/></svg>
              <div className={styles.modeLabel}>Credit</div>
              <div className={styles.modeSubLabel}>ادھار</div>
            </button>
            <button
              className={`${styles.modeCard} ${mode === 'installment' ? styles.modeCardActiveIn : ''}`}
              onClick={() => setMode('installment')} disabled={busy}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></svg>
              <div className={styles.modeLabel}>Installment</div>
              <div className={styles.modeSubLabel}>قسط</div>
            </button>
          </div>

          {/* Form for selected mode */}
          {mode === 'cash' && (
            <CashForm subtotal={subtotal} currencySymbol={currencySymbol} onChange={setCashPayload} />
          )}
          {mode === 'credit' && (
            <CreditForm subtotal={subtotal}
              customers={customers} selectedCustomer={selectedCustomer}
              justCreated={justCreated} onNewCustomer={() => setNewCustomerOpen(true)} defaultDueDate={defaultDueDate}
              onChange={setCreditPayload} />
          )}
          {mode === 'installment' && (
            <InstallmentForm subtotal={subtotal} currencySymbol={currencySymbol}
              customers={customers} selectedCustomer={selectedCustomer}
              justCreated={justCreated} onNewCustomer={() => setNewCustomerOpen(true)}
              planTemplates={installmentPlans} onAddStandardPlans={addStandardPlans} onChange={setInstallPayload} />
          )}
        </div>

        {/* Footer */}
        <div className={styles.footer}>
          <button className={styles.cancelBtn} onClick={onClose} disabled={busy}>Cancel</button>
          <button
            className={`${styles.completeBtn} ${mode === 'credit' ? styles.completeBtnCr : mode === 'installment' ? styles.completeBtnIn : ''}`}
            disabled={!canComplete || busy}
            onClick={handleComplete}
          >
            {busy ? <span className={styles.btnBusy}><Spinner size="sm" /> Processing…</span> : btnLabel}
          </button>
        </div>

        {/* While the sale is being saved: obvious progress, nothing underneath can be pressed */}
        {busy && (
          <div className={styles.processing} role="status" aria-live="polite">
            <Spinner size="lg" />
            <div className={styles.processingTitle}>Processing sale…</div>
            <div className={styles.processingSub}>Please wait, do not close this window</div>
          </div>
        )}
      </div>

      <QuickCustomerModal
        open={newCustomerOpen}
        onClose={() => setNewCustomerOpen(false)}
        onCreated={c => { setJustCreated(c); setNewCustomerOpen(false); onCustomerCreated(c); }}
      />
    </div>
  );
}
