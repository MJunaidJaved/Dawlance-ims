import { useState } from 'react';
import { paisaToDecimal, parseRupeesToPaisa, sumPaisa } from '@dawlance/shared';
import { useNavigate } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { ReportFilterBar } from '@/components/data/ReportFilterBar.js';
import { ReportTable, type ReportColumn } from '@/components/data/ReportTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { usePermission } from '@/hooks/usePermission.js';
import { Modal } from '@/components/base/Modal.js';
import { Button } from '@/components/base/Button.js';
import { Input } from '@/components/base/Input.js';
import { localToday } from '@/utils/format.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { formatDate, formatMoney } from '@/utils/format.js';

interface SaleOption { id: string; sale_no: string; customer_name: string | null; sale_date: string; total_payable: number }
interface SaleItem { id: string; product_name: string; model_code: string; quantity: number }
interface SaleDetail { id: string; sale_no: string; items: SaleItem[] }
type Line = { qty: string; condition: 'good' | 'damaged' };

interface ReturnRow {
  id: string; return_no: string; return_date: string; reason: string; refund_amount: number;
  refund_method: string | null; sale_id: string; sale_no: string; customer_name: string | null;
}

export function SaleReturnsPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();
  const canCreate = usePermission('sale_return.create');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [saleId, setSaleId] = useState('');
  const [lines, setLines] = useState<Record<string, Line>>({});
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState('');
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);
  const f = useReportFilters('last30');
  const { data, loading, refetch } = useQuery<ReturnRow[]>(`/api/analytics/sale-returns?from=${f.range.from}&to=${f.range.to}`, 0);
  const { data: sales } = useQuery<SaleOption[]>(open ? '/api/sales' : null);
  const { data: detail, loading: detailLoading } = useQuery<SaleDetail>(open && saleId ? `/api/sales/${saleId}` : null);
  const saleOptions = (Array.isArray(sales) ? sales : [])
    .filter(x => `${x.sale_no} ${x.customer_name ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 30);

  function reset() { setOpen(false); setSearch(''); setSaleId(''); setLines({}); setReason(''); setRefund(''); setMethod('cash'); }

  async function submit() {
    const items = Object.entries(lines)
      .map(([saleItemId, l]) => ({ saleItemId, quantity: Number.parseInt(l.qty, 10), condition: l.condition }))
      .filter(i => Number.isInteger(i.quantity) && i.quantity > 0);
    const refundAmount = refund.trim() ? parseRupeesToPaisa(refund) : 0;
    if (!saleId) { addToast('error', 'Choose the sale being returned'); return; }
    if (items.length === 0) { addToast('error', 'Enter a quantity for at least one item'); return; }
    if (reason.trim().length < 3) { addToast('error', 'Give a reason for the return'); return; }
    if (refundAmount === null) { addToast('error', 'Enter a valid refund amount, or leave it empty'); return; }
    setBusy(true);
    try {
      await api.post('/api/sale-returns', { saleId, returnDate: localToday(), reason: reason.trim(), refundAmount, refundMethod: refundAmount > 0 ? method : undefined, items });
      addToast('success', 'Return recorded and stock updated');
      reset();
      refetch();
    } catch { /* api layer shows the reason */ } finally { setBusy(false); }
  }

  const rows = Array.isArray(data) ? data : [];
  const total = sumPaisa(rows.map(r => r.refund_amount));
  const cols: ReportColumn<ReturnRow>[] = [
    { key: 'n', header: 'Return no', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.return_no}</span>, csv: r => r.return_no, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'd', header: 'Date', render: r => formatDate(r.return_date), csv: r => r.return_date },
    { key: 's', header: 'Original sale', render: r => <a style={{ cursor: 'pointer', color: 'var(--color-primary)' }} onClick={() => navigate(`/sales/${r.sale_id}`)}>{r.sale_no}</a>, csv: r => r.sale_no },
    { key: 'c', header: 'Customer', render: r => r.customer_name ?? 'Walk-in', csv: r => r.customer_name },
    { key: 'r', header: 'Reason', render: r => r.reason, csv: r => r.reason },
    { key: 'm', header: 'Refund method', render: r => r.refund_method ?? '–', csv: r => r.refund_method },
    { key: 'a', header: 'Refund', align: 'right', render: r => <MoneyDisplay amount={r.refund_amount} />, csv: r => paisaToDecimal(r.refund_amount), footer: formatMoney(total), footerCsv: paisaToDecimal(total) },
  ];
  return (
    <FormLayout actions={canCreate ? [{ label: '+ New Return', primary: true, onClick: () => setOpen(true) }] : []}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ReportFilterBar f={f} showProduct={false} />
        <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename={`Sale_Returns_${f.range.from}_to_${f.range.to}`} emptyMessage="No returns in this period" />
      </div>
      <Modal open={open} onClose={reset} title="New Sale Return" size="lg"
        footer={<><Button variant="secondary" onClick={reset}>Cancel</Button><Button onClick={submit} disabled={busy}>{busy ? 'Saving…' : 'Record return'}</Button></>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!saleId ? (
            <>
              <Input label="Find the sale (number or customer)" value={search} onChange={e => setSearch(e.target.value)} />
              <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--color-gray-200)' }}>
                {saleOptions.map(x => (
                  <div key={x.id} onClick={() => { setSaleId(x.id); setLines({}); }} style={{ padding: '7px 10px', cursor: 'pointer', borderBottom: '1px solid var(--color-gray-100)', fontSize: 13, display: 'flex', gap: 10 }}>
                    <span style={{ fontFamily: 'monospace' }}>{x.sale_no}</span><span style={{ flex: 1 }}>{x.customer_name ?? 'Walk-in'}</span><span>{formatDate(x.sale_date)}</span><span>{formatMoney(x.total_payable)}</span>
                  </div>
                ))}
                {saleOptions.length === 0 && <div style={{ padding: 14, color: 'var(--color-gray-400)', fontSize: 12 }}>No matching sales</div>}
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 13 }}>Sale <b>{detail?.sale_no ?? '…'}</b> <a style={{ cursor: 'pointer', color: 'var(--color-primary)', marginLeft: 8 }} onClick={() => { setSaleId(''); setLines({}); }}>change</a></div>
              {detailLoading && <div style={{ fontSize: 12 }}>Loading items…</div>}
              {(detail?.items ?? []).map(it => {
                const l = lines[it.id] ?? { qty: '', condition: 'good' as const };
                return (
                  <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 110px', gap: 8, alignItems: 'end' }}>
                    <div style={{ fontSize: 13 }}>{it.product_name}<div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>{it.model_code} · sold {it.quantity}</div></div>
                    <Input label="Return qty" inputMode="numeric" value={l.qty} onChange={e => setLines({ ...lines, [it.id]: { ...l, qty: e.target.value } })} />
                    <label style={{ fontSize: 11 }}>Condition
                      <select value={l.condition} onChange={e => setLines({ ...lines, [it.id]: { ...l, condition: e.target.value as Line['condition'] } })} style={{ width: '100%', padding: 5, fontSize: 12 }}>
                        <option value="good">Good</option><option value="damaged">Damaged</option>
                      </select>
                    </label>
                  </div>
                );
              })}
              <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <Input label="Refund amount (Rs, optional)" inputMode="decimal" value={refund} onChange={e => setRefund(e.target.value)} />
                <label style={{ fontSize: 11 }}>Refund method
                  <select value={method} onChange={e => setMethod(e.target.value)} style={{ width: '100%', padding: 5, fontSize: 12 }}>
                    <option value="cash">Cash</option><option value="bank">Bank</option><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option><option value="adjust_balance">Adjust customer balance</option>
                  </select>
                </label>
              </div>
              <div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>Returned items go back into stock. Recording a return does not change what the customer owes. Use an adjustment for that.</div>
            </>
          )}
        </div>
      </Modal>
    </FormLayout>
  );
}
