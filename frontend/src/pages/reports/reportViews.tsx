import { useState } from 'react';
import {
  ageingBucket, AGEING_BUCKETS, daysBetween, formatBps, marginBps, paisaToDecimal, profitPaisa, shareBps, sumPaisa,
} from '@dawlance/shared';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { ReportTable, type ReportColumn } from '@/components/data/ReportTable.js';
import { Panel, Grid } from '@/components/data/Panel.js';
import { StatCard } from '@/components/data/StatCard.js';
import { BarList, Donut } from '@/components/charts/Charts.js';
import { useQuery } from '@/hooks/useQuery.js';
import type { ReportFilterState } from '@/hooks/useReportRange.js';
import {
  METHOD_LABELS, MOVEMENT_LABELS, PURPOSE_LABELS, SALE_TYPE_NAMES, daysSince,
} from '@/utils/analytics.js';
import { formatCompactMoney, formatDate, formatDateTime, formatMoney, localToday } from '@/utils/format.js';
import type {
  AuditRow, Breakdown, ClosingRow, CollectionsReport, DailyRow, PendingPayment, Receivables, Snapshot,
  StockMovement, StockStatementRow, SupplierPayable, TopProduct,
} from '@/types/analytics.js';

type V = { f: ReportFilterState };

const money = (n: number) => <MoneyDisplay amount={n} />;
const num = (n: number) => <span>{n}</span>;
const fname = (name: string, f: ReportFilterState) => `${name}_${f.range.from}_to_${f.range.to}`;
const dec = paisaToDecimal;

function rowsOf<T>(d: T[] | null): T[] { return Array.isArray(d) ? d : []; }

// ── Sales & profit ─────────────────────────────────────────────────────────

export function DailySummaryView({ f }: V) {
  const { data, loading } = useQuery<DailyRow[]>(`/api/analytics/trends?${f.qs()}`);
  const rows = rowsOf(data).slice().reverse();
  const t = {
    sales: sumPaisa(rows.map(r => r.sales_count)), rev: sumPaisa(rows.map(r => r.revenue)),
    disc: sumPaisa(rows.map(r => r.discount)), cost: sumPaisa(rows.map(r => r.cost)), units: sumPaisa(rows.map(r => r.units)),
  };
  const cols: ReportColumn<DailyRow>[] = [
    { key: 'd', header: 'Date', render: r => formatDate(r.date), csv: r => r.date, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 's', header: 'Sales', align: 'right', render: r => num(r.sales_count), csv: r => r.sales_count, footer: t.sales, footerCsv: t.sales },
    { key: 'u', header: 'Units', align: 'right', render: r => num(r.units), csv: r => r.units, footer: t.units, footerCsv: t.units },
    { key: 'r', header: 'Revenue', align: 'right', render: r => money(r.revenue), csv: r => dec(r.revenue), footer: formatMoney(t.rev), footerCsv: dec(t.rev) },
    { key: 'dc', header: 'Discounts', align: 'right', render: r => money(r.discount), csv: r => dec(r.discount), footer: formatMoney(t.disc), footerCsv: dec(t.disc) },
    { key: 'c', header: 'Cost', align: 'right', render: r => money(r.cost), csv: r => dec(r.cost), footer: formatMoney(t.cost), footerCsv: dec(t.cost) },
    { key: 'p', header: 'Profit', align: 'right', render: r => money(profitPaisa(r.revenue, r.cost)), csv: r => dec(profitPaisa(r.revenue, r.cost)), footer: formatMoney(profitPaisa(t.rev, t.cost)), footerCsv: dec(profitPaisa(t.rev, t.cost)) },
    { key: 'm', header: 'Margin', align: 'right', render: r => formatBps(marginBps(r.revenue, r.cost)), csv: r => formatBps(marginBps(r.revenue, r.cost)), footer: formatBps(marginBps(t.rev, t.cost)), footerCsv: formatBps(marginBps(t.rev, t.cost)) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.date} loading={loading} filename={fname('Daily_Summary', f)}
    note={f.productId || f.categoryId ? 'Filtered: line-level figures' : 'Revenue = amount payable on each sale'} />;
}

export function ProductProfitView({ f }: V) {
  const { data, loading } = useQuery<Breakdown>(`/api/analytics/breakdown?${f.qs()}&limit=200`);
  const rows = rowsOf(data?.top_products ?? null);
  const rev = sumPaisa(rows.map(r => r.revenue)), cost = sumPaisa(rows.map(r => r.cost)), units = sumPaisa(rows.map(r => r.units));
  const cols: ReportColumn<TopProduct>[] = [
    { key: 'm', header: 'Model', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.model_code}</span>, csv: r => r.model_code, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'n', header: 'Product', render: r => r.name, csv: r => r.name },
    { key: 'c', header: 'Category', render: r => r.category_name, csv: r => r.category_name },
    { key: 'u', header: 'Units', align: 'right', render: r => num(r.units), csv: r => r.units, footer: units, footerCsv: units },
    { key: 'r', header: 'Revenue', align: 'right', render: r => money(r.revenue), csv: r => dec(r.revenue), footer: formatMoney(rev), footerCsv: dec(rev) },
    { key: 'k', header: 'Cost', align: 'right', render: r => money(r.cost), csv: r => dec(r.cost), footer: formatMoney(cost), footerCsv: dec(cost) },
    { key: 'p', header: 'Profit', align: 'right', render: r => money(profitPaisa(r.revenue, r.cost)), csv: r => dec(profitPaisa(r.revenue, r.cost)), footer: formatMoney(profitPaisa(rev, cost)), footerCsv: dec(profitPaisa(rev, cost)) },
    { key: 'mg', header: 'Margin', align: 'right', render: r => formatBps(marginBps(r.revenue, r.cost)), csv: r => formatBps(marginBps(r.revenue, r.cost)), footer: formatBps(marginBps(rev, cost)), footerCsv: formatBps(marginBps(rev, cost)) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.product_id} loading={loading} filename={fname('Product_Profit', f)} note="Cost = purchase cost recorded on each sale line" />;
}

export function CategoryView({ f }: V) {
  const { data, loading } = useQuery<Breakdown>(`/api/analytics/breakdown?${f.qs()}&limit=10`);
  const cats = rowsOf(data?.by_category ?? null);
  const types = rowsOf(data?.by_sale_type ?? null);
  const total = sumPaisa(cats.map(c => c.revenue));
  const cols: ReportColumn<(typeof cats)[number]>[] = [
    { key: 'n', header: 'Category', render: r => r.category_name, csv: r => r.category_name, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'u', header: 'Units', align: 'right', render: r => num(r.units), csv: r => r.units },
    { key: 'r', header: 'Revenue', align: 'right', render: r => money(r.revenue), csv: r => dec(r.revenue), footer: formatMoney(total), footerCsv: dec(total) },
    { key: 's', header: 'Share', align: 'right', render: r => formatBps(shareBps(r.revenue, total)), csv: r => formatBps(shareBps(r.revenue, total)) },
    { key: 'p', header: 'Margin', align: 'right', render: r => formatBps(marginBps(r.revenue, r.cost)), csv: r => formatBps(marginBps(r.revenue, r.cost)) },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Grid min={320}>
        <Panel title="Revenue by category"><Donut slices={cats.map(c => ({ label: c.category_name, value: c.revenue }))} formatValue={formatCompactMoney} /></Panel>
        <Panel title="Revenue by sale type"><Donut slices={types.map(s => ({ label: SALE_TYPE_NAMES[s.sale_type] ?? s.sale_type, value: s.revenue }))} formatValue={formatCompactMoney} /></Panel>
      </Grid>
      <ReportTable columns={cols} rows={cats} rowKey={r => r.category_id || r.category_name} loading={loading} filename={fname('Category_Sales', f)} />
    </div>
  );
}

// ── Credit & installments ──────────────────────────────────────────────────

export function OverdueView({ f }: V) {
  const { data, loading } = useQuery<Receivables>(`/api/analytics/receivables?asOf=${localToday()}`);
  const asOf = data?.as_of ?? localToday();
  const plans = rowsOf(data?.plans ?? null).filter(p => p.overdue_amount > 0).map(p => {
    const days = p.oldest_unpaid_due ? daysBetween(p.oldest_unpaid_due, asOf) : 0;
    return { ...p, days, bucket: ageingBucket(days) };
  }).sort((a, b) => b.days - a.days);
  const bucketTotals = AGEING_BUCKETS.map(b => ({ b, amt: sumPaisa(plans.filter(p => p.bucket === b).map(p => p.overdue_amount)), n: plans.filter(p => p.bucket === b).length }));
  const total = sumPaisa(plans.map(p => p.overdue_amount));
  void f;
  const cols: ReportColumn<(typeof plans)[number]>[] = [
    { key: 'c', header: 'Customer', render: r => r.customer_name ?? '–', csv: r => r.customer_name, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'ph', header: 'Phone', render: r => r.phone ?? '–', csv: r => r.phone },
    { key: 's', header: 'Sale', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span>, csv: r => r.sale_no },
    { key: 'o', header: 'Oldest unpaid due', render: r => r.oldest_unpaid_due ? formatDate(r.oldest_unpaid_due) : '–', csv: r => r.oldest_unpaid_due },
    { key: 'd', header: 'Days overdue', align: 'right', render: r => <b>{r.days}</b>, csv: r => r.days },
    { key: 'b', header: 'Bucket', render: r => <Badge variant={r.days > 60 ? 'error' : r.days > 30 ? 'warning' : 'default'}>{r.bucket}</Badge>, csv: r => r.bucket },
    { key: 'a', header: 'Overdue', align: 'right', render: r => <MoneyDisplay amount={r.overdue_amount} color="owed" />, csv: r => dec(r.overdue_amount), footer: formatMoney(total), footerCsv: dec(total) },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Grid min={150}>
        {bucketTotals.map(b => <StatCard key={b.b} loading={loading} label={`${b.b} days`} accent={b.b === '90+' ? 'warning' : 'default'} value={<MoneyDisplay amount={b.amt} size="kpi" color="owed" />} footer={`${b.n} plan${b.n === 1 ? '' : 's'}`} />)}
      </Grid>
      <ReportTable columns={cols} rows={plans} rowKey={r => r.plan_id} loading={loading} filename={`Overdue_Ageing_${asOf}`}
        emptyMessage="No overdue installments" note="Payments are applied to the oldest installment first" />
    </div>
  );
}

export function CollectionsView({ f }: V) {
  const { data, loading } = useQuery<CollectionsReport>(`/api/analytics/collections?${f.qs()}`);
  const { data: snap } = useQuery<Snapshot>(`/api/analytics/snapshot?asOf=${localToday()}`);
  const methods = rowsOf(data?.by_method ?? null);

  // One row per shop day: what fell due, and what was collected (a day can arrive as two partial rows).
  const byDate = new Map<string, { date: string; due: number[]; got: number[] }>();
  const slot = (date: string) => byDate.get(date) ?? (byDate.set(date, { date, due: [], got: [] }), byDate.get(date)!);
  for (const r of rowsOf(data?.installments_due ?? null)) slot(r.date).due.push(r.amount);
  for (const r of rowsOf(data?.installments_collected ?? null)) slot(r.date).got.push(r.amount);
  const days = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
    .map(d => ({ date: d.date, expected: sumPaisa(d.due), collected: sumPaisa(d.got) }));

  const exp = sumPaisa(days.map(d => d.expected)), col = sumPaisa(days.map(d => d.collected));
  const byMethod = new Map<string, number>();
  for (const m of methods) byMethod.set(m.method, sumPaisa([byMethod.get(m.method) ?? 0, m.amount]));
  const byPurpose = new Map<string, number>();
  for (const m of methods) byPurpose.set(m.purpose, sumPaisa([byPurpose.get(m.purpose) ?? 0, m.amount]));
  const cols: ReportColumn<(typeof days)[number]>[] = [
    { key: 'd', header: 'Date', render: r => formatDate(r.date), csv: r => r.date, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'e', header: 'Installments due', align: 'right', render: r => money(r.expected), csv: r => dec(r.expected), footer: formatMoney(exp), footerCsv: dec(exp) },
    { key: 'c', header: 'Installments collected', align: 'right', render: r => money(r.collected), csv: r => dec(r.collected), footer: formatMoney(col), footerCsv: dec(col) },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Grid min={320}>
        <Panel title="All money collected by method" right={<span>verified only</span>}>
          <BarList rows={[...byMethod].map(([k, v]) => ({ label: METHOD_LABELS[k] ?? k, value: v })).sort((a, b) => b.value - a.value)} formatValue={formatMoney} />
        </Panel>
        <Panel title="Collected by purpose">
          <BarList color="#00b894" rows={[...byPurpose].map(([k, v]) => ({ label: PURPOSE_LABELS[k] ?? k, value: v })).sort((a, b) => b.value - a.value)} formatValue={formatMoney} />
        </Panel>
      </Grid>
      {snap && snap.pending.pending_count > 0 && (
        <div style={{ fontSize: 12, color: 'var(--color-warning)' }}>
          {snap.pending.pending_count} online payment(s) worth {formatMoney(snap.pending.pending_amount)} are awaiting verification and are not counted above.
        </div>
      )}
      <ReportTable columns={cols} rows={days} rowKey={r => r.date} loading={loading} filename={fname('Collections', f)} emptyMessage="No installments due or collected in this period" />
    </div>
  );
}

export function CreditCustomersView({ f }: V) {
  const { data, loading } = useQuery<Receivables>(`/api/analytics/receivables?asOf=${localToday()}`);
  const asOf = data?.as_of ?? localToday();
  const rows = rowsOf(data?.customers ?? null).map(c => ({ ...c, quiet: daysSince(c.last_payment_date, asOf) }));
  const total = sumPaisa(rows.map(r => r.balance));
  void f;
  const cols: ReportColumn<(typeof rows)[number]>[] = [
    { key: 'n', header: 'Customer', render: r => r.full_name, csv: r => r.full_name, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'p', header: 'Phone', render: r => r.phone ?? '–', csv: r => r.phone },
    { key: 'f', header: 'First credit', render: r => r.first_credit_date ? formatDate(r.first_credit_date) : '–', csv: r => r.first_credit_date },
    { key: 'l', header: 'Last payment', render: r => r.last_payment_date ? formatDate(r.last_payment_date) : 'Never', csv: r => r.last_payment_date },
    { key: 'q', header: 'Days since payment', align: 'right', render: r => r.quiet === null ? '–' : r.quiet, csv: r => r.quiet },
    { key: 'b', header: 'Owes', align: 'right', render: r => <MoneyDisplay amount={r.balance} color="owed" />, csv: r => dec(r.balance), footer: formatMoney(total), footerCsv: dec(total) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.customer_id} loading={loading} filename={`Credit_Customers_${asOf}`} emptyMessage="No customer owes money" note="Open a customer to print their statement" />;
}

export function PendingView({ f }: V) {
  const { data, loading } = useQuery<PendingPayment[]>('/api/analytics/pending-payments');
  const rows = rowsOf(data);
  const total = sumPaisa(rows.map(r => r.amount));
  void f;
  const cols: ReportColumn<PendingPayment>[] = [
    { key: 'r', header: 'Receipt', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.receipt_no}</span>, csv: r => r.receipt_no, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'd', header: 'Received', render: r => formatDateTime(r.received_at), csv: r => r.received_at },
    { key: 'c', header: 'Customer', render: r => r.customer_name ?? '–', csv: r => r.customer_name },
    { key: 'm', header: 'Method', render: r => METHOD_LABELS[r.method] ?? r.method, csv: r => r.method },
    { key: 't', header: 'Transaction ref', render: r => r.transaction_ref ?? '–', csv: r => r.transaction_ref },
    { key: 'a', header: 'Amount', align: 'right', render: r => money(r.amount), csv: r => dec(r.amount), footer: formatMoney(total), footerCsv: dec(total) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename="Pending_Verification" emptyMessage="Nothing is waiting for verification" note="These payments do not reduce any balance until verified" />;
}

// ── Stock ──────────────────────────────────────────────────────────────────

export function StockStatementView({ f }: V) {
  const { data, loading } = useQuery<StockStatementRow[]>(`/api/analytics/stock-statement?${f.qs()}`);
  const rows = rowsOf(data);
  const span = daysBetween(f.range.from, f.range.to) + 1;
  const cover = (r: StockStatementRow): number | null => (r.sold < 0 && r.closing > 0 ? Math.floor((r.closing * span) / -r.sold) : null);
  const cols: ReportColumn<StockStatementRow>[] = [
    { key: 'm', header: 'Model', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.model_code}</span>, csv: r => r.model_code },
    { key: 'n', header: 'Product', render: r => r.product_name, csv: r => r.product_name },
    { key: 'o', header: 'Opening', align: 'right', render: r => r.opening, csv: r => r.opening },
    { key: 'p', header: 'Purchased', align: 'right', render: r => r.purchased, csv: r => r.purchased },
    { key: 'i', header: 'Transfer in', align: 'right', render: r => r.transfer_in, csv: r => r.transfer_in },
    { key: 'rt', header: 'Returned', align: 'right', render: r => r.returned, csv: r => r.returned },
    { key: 's', header: 'Sold', align: 'right', render: r => r.sold, csv: r => r.sold },
    { key: 'to', header: 'Transfer out', align: 'right', render: r => r.transfer_out, csv: r => r.transfer_out },
    { key: 'd', header: 'Damaged', align: 'right', render: r => r.damaged, csv: r => r.damaged },
    { key: 'a', header: 'Adjusted', align: 'right', render: r => r.adjusted, csv: r => r.adjusted },
    { key: 'c', header: 'Closing', align: 'right', render: r => <b>{r.closing}</b>, csv: r => r.closing },
    { key: 'cv', header: 'Days of stock left', align: 'right', render: r => cover(r) ?? '–', csv: r => cover(r) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.product_id} loading={loading} filename={fname('Stock_Statement', f)}
    note="Opening + movements = Closing. Days left = closing stock at this period's selling rate" />;
}

export function StockHistoryView({ f }: V) {
  const [type, setType] = useState('');
  const { data, loading } = useQuery<StockMovement[]>(`/api/analytics/stock-history?${f.qs(f.range, type ? `type=${type}&limit=1000` : 'limit=1000')}`);
  const rows = rowsOf(data);
  const cols: ReportColumn<StockMovement>[] = [
    { key: 'd', header: 'Date', render: r => formatDateTime(r.created_at), csv: r => r.created_at },
    { key: 't', header: 'Type', render: r => <Badge variant={r.qty_change > 0 ? 'success' : 'warning'}>{MOVEMENT_LABELS[r.movement_type] ?? r.movement_type}</Badge>, csv: r => r.movement_type },
    { key: 'm', header: 'Model', render: r => r.model_code, csv: r => r.model_code },
    { key: 'p', header: 'Product', render: r => r.product_name, csv: r => r.product_name },
    { key: 'q', header: 'Qty', align: 'right', render: r => <b style={{ color: r.qty_change > 0 ? 'var(--color-success)' : 'var(--color-error)' }}>{r.qty_change > 0 ? `+${r.qty_change}` : r.qty_change}</b>, csv: r => r.qty_change },
    { key: 'r', header: 'Reason', render: r => r.reason ?? '', csv: r => r.reason },
    { key: 'u', header: 'By', render: r => r.created_by_name ?? '', csv: r => r.created_by_name },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
        <label htmlFor="mv-type">Movement type</label>
        <select id="mv-type" value={type} onChange={e => setType(e.target.value)} style={{ fontSize: 12, padding: '4px 6px' }}>
          <option value="">All</option>
          {Object.entries(MOVEMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename={fname('Stock_History', f)} emptyMessage="No stock movements in this period" />
    </div>
  );
}

// ── Finance & control ──────────────────────────────────────────────────────

export function SupplierPayablesView({ f }: V) {
  const { data, loading } = useQuery<SupplierPayable[]>('/api/analytics/supplier-payables');
  const rows = rowsOf(data).map(s => ({ ...s, owed: sumPaisa([s.opening_balance, s.purchased, -s.paid]) }));
  const total = sumPaisa(rows.map(r => r.owed));
  void f;
  const cols: ReportColumn<(typeof rows)[number]>[] = [
    { key: 'n', header: 'Supplier', render: r => r.name, csv: r => r.name, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'o', header: 'Opening', align: 'right', render: r => money(r.opening_balance), csv: r => dec(r.opening_balance) },
    { key: 'p', header: 'Purchased', align: 'right', render: r => money(r.purchased), csv: r => dec(r.purchased) },
    { key: 'a', header: 'Paid', align: 'right', render: r => money(r.paid), csv: r => dec(r.paid) },
    { key: 'w', header: 'We owe', align: 'right', render: r => <MoneyDisplay amount={r.owed} color={r.owed > 0 ? 'owed' : 'default'} />, csv: r => dec(r.owed), footer: formatMoney(total), footerCsv: dec(total) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.supplier_id} loading={loading} filename="Supplier_Payables" emptyMessage="No suppliers" />;
}

export function ClosingHistoryView({ f }: V) {
  const { data, loading } = useQuery<ClosingRow[]>('/api/analytics/closing-history');
  const rows = rowsOf(data);
  void f;
  const cols: ReportColumn<ClosingRow>[] = [
    { key: 'd', header: 'Business date', render: r => formatDate(r.business_date), csv: r => r.business_date },
    { key: 'n', header: 'Closing no', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.closing_no}</span>, csv: r => r.closing_no },
    { key: 'i', header: 'Cash in', align: 'right', render: r => money(r.system_cash_in), csv: r => dec(r.system_cash_in) },
    { key: 'o', header: 'Cash out', align: 'right', render: r => money(r.system_cash_out), csv: r => dec(r.system_cash_out) },
    { key: 'c', header: 'Counted', align: 'right', render: r => money(r.counted_cash), csv: r => dec(r.counted_cash) },
    { key: 'v', header: 'Difference', align: 'right', render: r => r.difference === 0 ? <Badge variant="success">Balanced</Badge> : <MoneyDisplay amount={r.difference} color={r.difference < 0 ? 'owed' : 'credit'} />, csv: r => dec(r.difference) },
    { key: 'e', header: 'Explanation', render: r => r.explanation ?? '', csv: r => r.explanation },
    { key: 'b', header: 'Closed by', render: r => r.closed_by_name ?? '', csv: r => r.closed_by_name },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename="Day_Closing_History" emptyMessage="No days have been closed yet" />;
}

export function AuditView({ f }: V) {
  const { data, loading } = useQuery<AuditRow[]>(`/api/analytics/audit-log?from=${f.range.from}&to=${f.range.to}&limit=1000`);
  const rows = rowsOf(data);
  const cols: ReportColumn<AuditRow>[] = [
    { key: 'd', header: 'When', render: r => formatDateTime(r.created_at), csv: r => r.created_at },
    { key: 'u', header: 'User', render: r => r.user_name ?? '–', csv: r => r.user_name },
    { key: 'a', header: 'Action', render: r => <Badge variant="default">{r.action}</Badge>, csv: r => r.action },
    { key: 't', header: 'Record type', render: r => r.table_name, csv: r => r.table_name },
    { key: 'i', header: 'Record id', render: r => <span style={{ fontFamily: 'monospace', fontSize: 11 }}>{r.record_id.slice(0, 13)}</span>, csv: r => r.record_id },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename={fname('Audit_Log', f)} emptyMessage="No activity recorded in this period" />;
}
