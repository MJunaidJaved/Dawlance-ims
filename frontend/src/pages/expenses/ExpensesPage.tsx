import { useState } from 'react';
import { paisaToDecimal, sumPaisa } from '@dawlance/shared';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { ReportFilterBar } from '@/components/data/ReportFilterBar.js';
import { ReportTable, type ReportColumn } from '@/components/data/ReportTable.js';
import { StatCard } from '@/components/data/StatCard.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Panel, Grid } from '@/components/data/Panel.js';
import { Donut } from '@/components/charts/Charts.js';
import { Modal } from '@/components/base/Modal.js';
import { Input } from '@/components/base/Input.js';
import { Button } from '@/components/base/Button.js';
import { Badge } from '@/components/base/Badge.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { usePermission } from '@/hooks/usePermission.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { formatCompactMoney, formatDate, formatMoney, localToday } from '@/utils/format.js';

interface Expense {
  id: string; expense_date: string; category: string; description: string | null; amount: number;
  paid_from_cash: number; created_by_name: string | null; voided_at: string | null; void_reason: string | null;
}
interface ExpenseReport { rows: Expense[]; by_category: Array<{ category: string; entries: number; amount: number }>; total: { entries: number; amount: number } }

/** Suggestions only — any category text is accepted. */
const SUGGESTED = ['Rent', 'Electricity', 'Salaries', 'Transport', 'Fuel', 'Repairs', 'Marketing', 'Refreshments', 'Other'];

/** "1234.50" -> 123450 paisa without floats. Returns null if not a valid positive amount. */
function rupeesToPaisa(text: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const paisa = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return paisa > 0 ? paisa : null;
}

export function ExpensesPage() {
  const api = useApi();
  const { addToast } = useToast();
  const canAdd = usePermission('closing.create');
  const canVoid = usePermission('reversal.create');
  const f = useReportFilters('thisMonth');
  const { data, loading, refetch } = useQuery<ExpenseReport>(`/api/expenses?from=${f.range.from}&to=${f.range.to}`, 0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ date: localToday(), category: 'Rent', description: '', amount: '', fromCash: true });
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const [reason, setReason] = useState('');

  const rows = data?.rows ?? [];
  const live = rows.filter(r => !r.voided_at);
  const cash = sumPaisa(live.filter(r => r.paid_from_cash).map(r => r.amount));

  async function save() {
    const amount = rupeesToPaisa(form.amount);
    if (amount === null) { addToast('error', 'Enter a valid amount, like 1500 or 1500.50'); return; }
    if (!form.category.trim()) { addToast('error', 'Choose or type a category'); return; }
    setBusy(true);
    try {
      await api.post('/api/expenses', {
        expenseDate: form.date, category: form.category.trim(),
        description: form.description.trim() || null, amount, paidFromCash: form.fromCash,
      });
      addToast('success', 'Expense recorded');
      setOpen(false);
      setForm({ ...form, description: '', amount: '' });
      refetch();
    } catch { /* api layer already toasted */ } finally { setBusy(false); }
  }

  async function doVoid() {
    if (!voiding) return;
    setBusy(true);
    try {
      await api.post(`/api/expenses/${voiding.id}/void`, { reason: reason.trim() });
      addToast('success', 'Expense voided');
      setVoiding(null); setReason('');
      refetch();
    } catch { /* toasted */ } finally { setBusy(false); }
  }

  const cols: ReportColumn<Expense>[] = [
    { key: 'd', header: 'Date', render: r => formatDate(r.expense_date), csv: r => r.expense_date, footer: 'Total (excl. voided)', footerCsv: 'TOTAL' },
    { key: 'c', header: 'Category', render: r => r.category, csv: r => r.category },
    { key: 'n', header: 'Notes', render: r => r.description ?? '', csv: r => r.description },
    { key: 'p', header: 'Paid', render: r => r.paid_from_cash ? 'Cash' : 'Bank / other', csv: r => (r.paid_from_cash ? 'Cash' : 'Bank/other') },
    { key: 'u', header: 'By', render: r => r.created_by_name ?? '', csv: r => r.created_by_name },
    { key: 'a', header: 'Amount', align: 'right',
      render: r => r.voided_at ? <span style={{ textDecoration: 'line-through', color: 'var(--color-gray-400)' }}>{formatMoney(r.amount)}</span> : <MoneyDisplay amount={r.amount} />,
      csv: r => paisaToDecimal(r.amount), footer: formatMoney(data?.total.amount ?? 0), footerCsv: paisaToDecimal(data?.total.amount ?? 0) },
    { key: 's', header: '', render: r => r.voided_at
      ? <Badge variant="error">Voided</Badge>
      : canVoid ? <Button variant="ghost" onClick={() => setVoiding(r)}>Void</Button> : null,
      csv: r => (r.voided_at ? `Voided: ${r.void_reason ?? ''}` : '') },
  ];

  return (
    <FormLayout actions={canAdd ? [{ label: '+ Add Expense', primary: true, onClick: () => setOpen(true) }] : []}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ReportFilterBar f={f} showProduct={false} />
        <Grid min={200}>
          <StatCard loading={loading} label="Total expenses" accent="warning" value={<MoneyDisplay amount={data?.total.amount ?? 0} size="kpi" color="owed" />} footer={`${data?.total.entries ?? 0} entries`} />
          <StatCard loading={loading} label="Paid in cash" value={<MoneyDisplay amount={cash} size="kpi" />} footer="Cash that left the drawer" />
        </Grid>
        <Panel title="By category">
          <Donut slices={(data?.by_category ?? []).map(c => ({ label: c.category, value: c.amount }))} formatValue={formatCompactMoney} />
        </Panel>
        <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename={`Expenses_${f.range.from}_to_${f.range.to}`} emptyMessage="No expenses recorded in this period" />
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add Expense"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Input label="Date" type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
          <Input label="Category" list="expense-cats" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} />
          <datalist id="expense-cats">{SUGGESTED.map(c => <option key={c} value={c} />)}</datalist>
          <Input label="Amount (Rs)" inputMode="decimal" placeholder="1500" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
          <Input label="Notes (optional)" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={form.fromCash} onChange={e => setForm({ ...form, fromCash: e.target.checked })} /> Paid in cash from the drawer
          </label>
        </div>
      </Modal>

      <Modal open={voiding !== null} onClose={() => setVoiding(null)} title="Void expense" size="sm"
        footer={<><Button variant="secondary" onClick={() => setVoiding(null)}>Cancel</Button><Button variant="danger" onClick={doVoid} disabled={busy || reason.trim().length < 3}>Void</Button></>}>
        <div style={{ fontSize: 12, marginBottom: 8 }}>
          {voiding && <>Void <b>{formatMoney(voiding.amount)}</b> ({voiding.category}, {formatDate(voiding.expense_date)})? It stays in the list for the audit trail.</>}
        </div>
        <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} />
      </Modal>
    </FormLayout>
  );
}
