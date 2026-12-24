import { useMemo, useState } from 'react';
import { paisa, parseRupeesToPaisa, subMoney } from '@dawlance/shared';
import { Modal } from '@/components/base/Modal.js';
import { Button } from '@/components/base/Button.js';
import { Input } from '@/components/base/Input.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';
import { printPaymentReceipt } from '@/components/receipt/printPaymentReceipt.js';
import { formatMoney } from '@/utils/format.js';

interface CustomerOption { id: string; full_name: string; phone: string; balance: number }
interface PlanOption { id: string; sale_no: string; status: string; product_names: string | null }
interface Result { id: string; receiptNo: string; applied: number; tendered: number; changeDue: number }

const METHODS = [
  { value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank transfer' },
  { value: 'jazzcash', label: 'JazzCash' }, { value: 'easypaisa', label: 'Easypaisa' }, { value: 'bank_card', label: 'Card' },
];

/**
 * Take a payment on a customer's credit balance or an installment plan. For cash, the customer may hand over
 * more than is due: only what is due is recorded and the rest is shown as change to give back immediately.
 */
export function ReceivePaymentModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const api = useApi();
  const { addToast } = useToast();
  const [search, setSearch] = useState('');
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  const [target, setTarget] = useState('credit'); // 'credit' or a plan id
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [txRef, setTxRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // One id per attempt: if the request is retried (double click, dropped connection), the server records it once.
  const [attemptId, setAttemptId] = useState(() => crypto.randomUUID());

  const { data: customers } = useQuery<CustomerOption[]>(open ? '/api/customers' : null);
  const { data: plans } = useQuery<PlanOption[]>(open && customer ? `/api/customers/${customer.id}/installments` : null);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (Array.isArray(customers) ? customers : [])
      .filter(c => q === '' || `${c.full_name} ${c.phone}`.toLowerCase().includes(q)).slice(0, 25);
  }, [customers, search]);

  const livePlans = (Array.isArray(plans) ? plans : []).filter(p => p.status === 'active' || p.status === 'defaulted');
  const due = target === 'credit' && customer ? customer.balance : undefined;
  const offered = parseRupeesToPaisa(amount);
  const change = due !== undefined && offered !== null && method === 'cash' && offered > due ? subMoney(paisa(offered), paisa(due)) : 0;

  function reset() {
    setSearch(''); setCustomer(null); setTarget('credit'); setMethod('cash'); setAmount(''); setTxRef('');
    setResult(null); setAttemptId(crypto.randomUUID());
  }
  function close() { reset(); onClose(); }

  async function submit() {
    if (!customer) { addToast('error', 'Choose the customer first'); return; }
    if (offered === null || offered === 0) { addToast('error', 'Enter the amount received, like 5000 or 5000.50'); return; }
    if (method !== 'cash' && !txRef.trim()) { addToast('error', 'Enter the transaction reference'); return; }
    setBusy(true);
    try {
      const r = await api.post<Result>('/api/payments', {
        id: attemptId,
        customerId: customer.id,
        ...(target === 'credit' ? { purpose: 'credit' } : { purpose: 'installment', planId: target }),
        method, amount: offered, ...(method !== 'cash' ? { transactionRef: txRef.trim() } : {}),
      });
      setResult(r);
      onDone();
    } catch { /* the api layer shows why (e.g. nothing is due, or online overpayment) */ } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={close} title={result ? 'Payment received' : 'Receive Payment'} size="lg"
      footer={result
        ? <><Button variant="secondary" onClick={() => printPaymentReceipt({
              receipt_no: result.receiptNo, customer_name: customer?.full_name ?? null,
              purpose: target === 'credit' ? 'credit' : 'installment', method, amount: result.applied,
              received_at: new Date().toISOString(), needs_verification: method === 'cash' ? 0 : 1, verified: 0,
            })}>Print receipt</Button><Button onClick={close}>Done</Button></>
        : <><Button variant="secondary" onClick={close}>Cancel</Button><Button onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</Button></>}>
      {result ? (
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 13 }}>Receipt <b style={{ fontFamily: 'monospace' }}>{result.receiptNo}</b></div>
          <div style={{ fontSize: 15 }}>Recorded: <b>{formatMoney(result.applied)}</b></div>
          {result.changeDue > 0 && (
            <div role="alert" style={{ background: '#FFF3E0', border: '2px solid #F57C00', borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#7A3E00' }}>GIVE CHANGE TO CUSTOMER</div>
              <div style={{ fontSize: 34, fontWeight: 800, color: '#7A3E00' }}>{formatMoney(result.changeDue)}</div>
              <div style={{ fontSize: 12, color: '#7A3E00' }}>Received {formatMoney(result.tendered)}</div>
            </div>
          )}
          {method !== 'cash' && <div style={{ fontSize: 12, color: 'var(--color-gray-600)' }}>Online payments count only after they are verified.</div>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!customer ? (
            <>
              <Input label="Find customer (name or phone)" value={search} onChange={e => setSearch(e.target.value)} autoFocus />
              <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid var(--color-gray-200)' }}>
                {matches.map(c => (
                  <div key={c.id} onClick={() => { setCustomer(c); setTarget('credit'); }}
                    style={{ padding: '7px 10px', cursor: 'pointer', borderBottom: '1px solid var(--color-gray-100)', fontSize: 13, display: 'flex', gap: 10 }}>
                    <span style={{ flex: 1 }}>{c.full_name}</span><span>{c.phone}</span>
                    <span style={{ color: c.balance > 0 ? 'var(--color-error)' : 'inherit' }}>{c.balance > 0 ? `owes ${formatMoney(c.balance)}` : ''}</span>
                  </div>
                ))}
                {matches.length === 0 && <div style={{ padding: 14, color: 'var(--color-gray-400)', fontSize: 12 }}>No matching customers</div>}
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 14 }}><b>{customer.full_name}</b> <span style={{ color: 'var(--color-gray-500)' }}>{customer.phone}</span>
                <a style={{ cursor: 'pointer', color: 'var(--color-primary)', marginLeft: 8, fontSize: 12 }} onClick={() => { setCustomer(null); setAmount(''); }}>change</a></div>
              <label style={{ fontSize: 11 }}>Pay towards
                <select value={target} onChange={e => setTarget(e.target.value)} style={{ width: '100%', padding: 6, fontSize: 13 }}>
                  <option value="credit">Credit account (owes {formatMoney(customer.balance)})</option>
                  {livePlans.map(p => <option key={p.id} value={p.id}>Installment plan · {p.sale_no}{p.product_names ? ` · ${p.product_names}` : ''}</option>)}
                </select>
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label style={{ fontSize: 11 }}>Method
                  <select value={method} onChange={e => setMethod(e.target.value)} style={{ width: '100%', padding: 6, fontSize: 13 }}>
                    {METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </label>
                <Input label={method === 'cash' ? 'Cash received (Rs)' : 'Amount (Rs)'} inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
              </div>
              {method !== 'cash' && <Input label="Transaction reference" value={txRef} onChange={e => setTxRef(e.target.value)} />}
              {change > 0 && (
                <div style={{ background: '#FFF3E0', border: '1px solid #F57C00', borderRadius: 8, padding: '8px 12px', fontSize: 13 }}>
                  More than is owed. Record <b>{formatMoney(due ?? 0)}</b> and give back <b>{formatMoney(change)}</b> change.
                </div>
              )}
              {method !== 'cash' && due !== undefined && offered !== null && offered > due && (
                <div style={{ color: 'var(--color-error)', fontSize: 12 }}>Online and card payments must be for the exact amount; change can only be given for cash.</div>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
