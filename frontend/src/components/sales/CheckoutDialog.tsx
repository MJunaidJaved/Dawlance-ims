import { paisa, parseRupeesToPaisa, subMoney } from '@dawlance/shared';
import { useState, useEffect } from 'react';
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
  duration_months: number;
  markup_bps: number;
  min_advance_bps: number;
  requires_guarantor: boolean;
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
  customers: Customer[];
  planTemplates: PlanTemplate[];
  selectedCustomer: Customer | null;
  subtotal: number;
  currencySymbol: string;
  onComplete: (payload: CompletePayload) => void;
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
function CreditForm({ subtotal, customers, selectedCustomer, onChange }: {
  subtotal: number;
  customers: Customer[];
  selectedCustomer: Customer | null;
  onChange: (v: {
    customerId: string; advanceAmount: number; method: string;
    txRef: string; dueDate: string; valid: boolean;
  }) => void;
}) {
  const [customer, setCustomer] = useState<Customer | null>(selectedCustomer);
  const [search, setSearch] = useState('');
  const [advance, setAdvance] = useState('0');
  const [txRef, setTxRef] = useState('');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });

  const advNum = Math.max(0, Number(advance) * 100);
  const remaining = subtotal - advNum;
  const valid = !!customer && (advance === '0' || Number(advance) >= 0);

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
        <input className={styles.fieldInput} type="number" min={0}
          value={advance} onChange={e => setAdvance(e.target.value)} />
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
function InstallmentForm({ subtotal, currencySymbol, customers, selectedCustomer, planTemplates, onChange }: {
  subtotal: number;
  currencySymbol: string;
  customers: Customer[];
  selectedCustomer: Customer | null;
  planTemplates: PlanTemplate[];
  onChange: (v: {
    customerId: string; planTemplateId: string; advanceAmount: number;
    method: string; txRef: string;
    guarantorName: string; guarantorPhone: string; valid: boolean;
  }) => void;
}) {
  const [customer, setCustomer] = useState<Customer | null>(selectedCustomer);
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState<PlanTemplate | null>(null);
  const [advance, setAdvance] = useState('0');
  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');

  const advNum = Math.max(0, Number(advance) * 100);
  const remaining = subtotal - advNum;
  const markupPaisa = plan ? Math.round(remaining * plan.markup_bps / 10000) : 0;
  const totalWithMarkup = remaining + markupPaisa;
  const months = plan?.duration_months ?? 0;
  const monthly = months > 0 ? Math.ceil(totalWithMarkup / months) : 0;
  const valid = !!customer && !!plan && (!plan.requires_guarantor || guarantorName.trim().length > 0);

  useEffect(() => {
    if (plan) {
      const minAdv = Math.round(subtotal * plan.min_advance_bps / 1000000);
      setAdvance(String(Math.round(minAdv / 100)));
    }
  }, [plan, subtotal]);

  useEffect(() => {
    onChange({ customerId: customer?.id ?? '', planTemplateId: plan?.id ?? '',
      advanceAmount: advNum, method: 'cash', txRef: '', guarantorName, guarantorPhone, valid });
  }, [customer, plan, advance, guarantorName, guarantorPhone]);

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
        <select className={styles.fieldInput} value={plan?.id ?? ''}
          onChange={e => setPlan(planTemplates.find(p => p.id === e.target.value) ?? null)}>
          <option value="">Select plan...</option>
          {planTemplates.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {/* Down payment */}
      <div className={styles.fieldGroup}>
        <label className={styles.fieldLabel}>Down Payment — پیشگی ({currencySymbol})</label>
        <input className={styles.fieldInput} type="number" min={0}
          value={advance} onChange={e => setAdvance(e.target.value)} />
      </div>

      {/* Calc table */}
      {plan && (
        <div className={styles.calcBox}>
          <div className={styles.calcRow}><span>Product Total</span><span>{formatRs(subtotal)}</span></div>
          <div className={styles.calcRow}><span>Down Payment</span><span>– {formatRs(advNum)}</span></div>
          <div className={styles.calcRow}><span>Remaining</span><span>{formatRs(Math.max(0, remaining))}</span></div>
          {markupPaisa > 0 && (
            <div className={styles.calcRow}><span>Markup ({plan.markup_bps / 100}%)</span><span>+ {formatRs(markupPaisa)}</span></div>
          )}
          <div className={`${styles.calcRow} ${styles.calcTotal}`}>
            <span>Total with Markup</span><span>{formatRs(totalWithMarkup)}</span>
          </div>
          <div className={`${styles.calcRow} ${styles.calcMonthly}`}>
            <span>Monthly Installment — ماہانہ قسط</span><span>{formatRs(monthly)} × {months}</span>
          </div>
        </div>
      )}

      {/* Guarantor */}
      {plan?.requires_guarantor && (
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
  open, onClose, items, customers, planTemplates, selectedCustomer,
  subtotal, currencySymbol, onComplete,
}: Props) {
  const [mode, setMode] = useState<SaleMode>('cash');

  const [cashPayload, setCashPayload] = useState<{ method: string; tendered: number; txRef: string; valid: boolean } | null>(null);
  const [creditPayload, setCreditPayload] = useState<{ customerId: string; advanceAmount: number; method: string; txRef: string; dueDate: string; valid: boolean } | null>(null);
  const [installPayload, setInstallPayload] = useState<{ customerId: string; planTemplateId: string; advanceAmount: number; method: string; txRef: string; guarantorName: string; guarantorPhone: string; valid: boolean } | null>(null);

  if (!open) return null;

  const canComplete =
    mode === 'cash' ? (cashPayload?.valid ?? false) :
    mode === 'credit' ? (creditPayload?.valid ?? false) :
    (installPayload?.valid ?? false);

  function handleComplete() {
    if (mode === 'cash' && cashPayload) {
      onComplete({ saleType: 'cash', paymentMethod: cashPayload.method, amountTendered: cashPayload.tendered, transactionRef: cashPayload.txRef });
    } else if (mode === 'credit' && creditPayload) {
      onComplete({ saleType: 'credit', paymentMethod: creditPayload.method, amountTendered: creditPayload.advanceAmount, transactionRef: creditPayload.txRef, customerId: creditPayload.customerId, dueDate: creditPayload.dueDate });
    } else if (mode === 'installment' && installPayload) {
      onComplete({ saleType: 'installment', paymentMethod: installPayload.method, amountTendered: installPayload.advanceAmount, transactionRef: installPayload.txRef, customerId: installPayload.customerId, planTemplateId: installPayload.planTemplateId, advanceAmount: installPayload.advanceAmount, guarantorName: installPayload.guarantorName, guarantorPhone: installPayload.guarantorPhone });
    }
  }

  const btnLabel = mode === 'cash' ? 'Complete Cash Sale — نقد' : mode === 'credit' ? 'Create Credit Sale — ادھار' : 'Create Installment Plan — قسط';

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.dialog} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className={styles.header}>
          <span>Checkout — رسید</span>
          <button className={styles.headerClose} onClick={onClose}>×</button>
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
              onClick={() => setMode('cash')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M2 10h20"/><circle cx="12" cy="14" r="2"/></svg>
              <div className={styles.modeLabel}>Cash Sale</div>
              <div className={styles.modeSubLabel}>نقد فروخت</div>
            </button>
            <button
              className={`${styles.modeCard} ${mode === 'credit' ? styles.modeCardActiveCr : ''}`}
              onClick={() => setMode('credit')}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 11a3 3 0 1 0 6 0 3 3 0 0 0-6 0"/><path d="M17.5 17.5A9 9 0 1 1 6.5 6.5"/><path d="m20 4-6 6"/></svg>
              <div className={styles.modeLabel}>Credit</div>
              <div className={styles.modeSubLabel}>ادھار</div>
            </button>
            <button
              className={`${styles.modeCard} ${mode === 'installment' ? styles.modeCardActiveIn : ''}`}
              onClick={() => setMode('installment')}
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
              onChange={setCreditPayload} />
          )}
          {mode === 'installment' && (
            <InstallmentForm subtotal={subtotal} currencySymbol={currencySymbol}
              customers={customers} selectedCustomer={selectedCustomer}
              planTemplates={planTemplates} onChange={setInstallPayload} />
          )}
        </div>

        {/* Footer */}
        <div className={styles.footer}>
          <button className={styles.cancelBtn} onClick={onClose}>Cancel</button>
          <button
            className={`${styles.completeBtn} ${mode === 'credit' ? styles.completeBtnCr : mode === 'installment' ? styles.completeBtnIn : ''}`}
            disabled={!canComplete}
            onClick={handleComplete}
          >
            {btnLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
