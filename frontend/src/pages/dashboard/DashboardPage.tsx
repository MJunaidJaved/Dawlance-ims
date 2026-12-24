import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { bucketHeatmap, changeBps, divMoney, formatBps, hourTotals, formatHour, marginBps, paisa, profitPaisa, sumPaisa } from '@dawlance/shared';
import { StatCard } from '@/components/data/StatCard.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { Badge } from '@/components/base/Badge.js';
import { Panel, Grid } from '@/components/data/Panel.js';
import { ReportFilterBar } from '@/components/data/ReportFilterBar.js';
import { BarList, ColumnChart, Delta, Donut, Heatmap, TrendChart } from '@/components/charts/Charts.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { buildSeries, METHOD_LABELS, SALE_TYPE_NAMES } from '@/utils/analytics.js';
import { formatCompactMoney, formatDate, formatMoney, localToday } from '@/utils/format.js';
import type { Breakdown, DailyRow, HourRow, Overview, Snapshot } from '@/types/analytics.js';
import styles from './DashboardPage.module.css';

interface UpcomingDue { schedule_id: string; plan_id: string; customer_name: string | null; due_date: string; amount_due: number; seq_no: number }
interface LowStockItem { product_id?: string; id?: string; product_name?: string; name?: string; model_number?: string | null; model_code?: string; category_name: string; qty_on_hand: number }

/** Shown instead of a figure that cannot be split by product (expenses, cash collected). */
const NA = <span style={{ fontSize: 22, fontWeight: 700, color: 'var(--color-gray-400)' }}>–</span>;
const NA_NOTE = 'Not shown with a product filter';
const NUM = (v: number) => <span style={{ fontSize: 22, fontWeight: 700 }}>{v}</span>;

function daysFromToday(dateStr: string): number {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr); due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

export function DashboardPage() {
  const navigate = useNavigate();
  const f = useReportFilters('last7');

  const cur = useQuery<Overview>(`/api/analytics/overview?${f.qs()}`, undefined, 60_000);
  const prev = useQuery<Overview>(`/api/analytics/overview?${f.qs(f.prev)}`);
  const trend = useQuery<DailyRow[]>(`/api/analytics/trends?${f.qs()}`);
  const brk = useQuery<Breakdown>(`/api/analytics/breakdown?${f.qs()}&limit=8`);
  const hourly = useQuery<HourRow[]>(`/api/analytics/hourly?${f.qs()}`);
  const snap = useQuery<Snapshot>(`/api/analytics/snapshot?asOf=${localToday()}`, undefined, 60_000);
  const { data: dues, loading: duesLoading } = useQuery<UpcomingDue[]>(`/api/dashboard/upcoming-dues?asOf=${localToday()}`);
  const { data: lowStock, loading: lowLoading } = useQuery<LowStockItem[]>('/api/dashboard/low-stock');

  const o = cur.data, p = prev.data;
  const rev = o?.totals.revenue ?? 0, cost = o?.totals.cost ?? 0;
  const profit = profitPaisa(rev, cost);
  const avg = o && o.totals.sales_count > 0 ? divMoney(paisa(rev), o.totals.sales_count) : 0;
  const prevAvg = p && p.totals.sales_count > 0 ? divMoney(paisa(p.totals.revenue), p.totals.sales_count) : 0;
  const collected = sumPaisa((o?.collections ?? []).map(r => r.amount));
  const prevCollected = sumPaisa((p?.collections ?? []).map(r => r.amount));
  const sn = snap.data;
  const filtered = !!(f.productId || f.categoryId);
  const netProfit = profitPaisa(profit, o?.expenses.amount ?? 0);

  const heat = useMemo(() => bucketHeatmap(hourly.data ?? []), [hourly.data]);
  const hours = useMemo(() => hourTotals(heat), [heat]);
  const peak = hours.reduce((b, h) => (h.sales > b.sales ? h : b), hours[0]!);

  const methodTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of o?.collections ?? []) m.set(r.method, sumPaisa([m.get(r.method) ?? 0, r.amount]));
    return [...m].map(([k, v]) => ({ label: METHOD_LABELS[k] ?? k, value: v })).sort((a, b) => b.value - a.value);
  }, [o?.collections]);

  const loading = cur.loading;
  const dueRows = Array.isArray(dues) ? dues : [];
  const lowRows = Array.isArray(lowStock) ? lowStock : [];

  const dueCols: Column<UpcomingDue>[] = [
    { key: 'cust', header: 'Customer', render: r => <span style={{ fontSize: 13 }}>{r.customer_name ?? '–'}</span> },
    { key: 'date', header: 'Due', width: 90, render: r => {
      const d = daysFromToday(r.due_date);
      return <span style={{ color: d < 0 ? 'var(--color-error)' : d <= 3 ? 'var(--color-warning)' : 'inherit', fontWeight: d <= 3 ? 600 : 400, fontSize: 13 }}>{formatDate(r.due_date)}</span>;
    }},
    { key: 'days', header: '', width: 70, render: r => {
      const d = daysFromToday(r.due_date);
      return d < 0 ? <Badge variant="error">Overdue</Badge> : d === 0 ? <Badge variant="warning">Today</Badge> : <span style={{ color: 'var(--color-gray-500)', fontSize: 12 }}>+{d}d</span>;
    }},
    { key: 'amt', header: 'Amount', width: 100, render: r => <MoneyDisplay amount={r.amount_due} color="owed" />, align: 'right' },
  ];
  const stockCols: Column<LowStockItem>[] = [
    { key: 'name', header: 'Product', render: r => <span style={{ fontSize: 13 }}>{r.product_name}</span> },
    { key: 'cat', header: 'Category', width: 100, render: r => <span style={{ fontSize: 12, color: 'var(--color-gray-600)' }}>{r.category_name}</span> },
    { key: 'qty', header: 'Stock', width: 60, align: 'center',
      render: r => <span style={{ fontSize: 14, fontWeight: 700, color: r.qty_on_hand <= 0 ? 'var(--color-error)' : 'var(--color-warning)' }}>{r.qty_on_hand}</span> },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}><span className={styles.toolbarTitle}>Dashboard</span></div>
      <div className={styles.body}>
        <ReportFilterBar f={f} />

        {cur.error ? (
          <div style={{ color: 'var(--color-error)', fontSize: 12 }}>
            Could not load figures.{' '}
            <button onClick={cur.refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>Retry</button>
          </div>
        ) : (
          <>
            <Grid min={190}>
              <StatCard loading={loading} label={filtered ? 'Revenue (filtered lines)' : 'Revenue'} accent="primary"
                value={<MoneyDisplay amount={rev} size="kpi" />}
                footer={<Delta bps={changeBps(rev, p?.totals.revenue ?? 0)} />} />
              <StatCard loading={loading} label="Sales" value={NUM(o?.totals.sales_count ?? 0)}
                footer={<Delta bps={changeBps(o?.totals.sales_count ?? 0, p?.totals.sales_count ?? 0)} />} />
              <StatCard loading={loading} label="Average sale" value={<MoneyDisplay amount={avg} size="kpi" />}
                footer={<Delta bps={changeBps(avg, prevAvg)} />} />
              <StatCard loading={loading} label="Gross profit" accent={profit < 0 ? 'warning' : 'success'}
                value={<MoneyDisplay amount={profit} size="kpi" />}
                footer={`Margin ${formatBps(marginBps(rev, cost))}`} />
              <StatCard loading={loading} label="Expenses" accent="warning"
                value={filtered ? NA : <MoneyDisplay amount={o?.expenses.amount ?? 0} size="kpi" color="owed" />}
                footer={filtered ? NA_NOTE : <Delta bps={changeBps(o?.expenses.amount ?? 0, p?.expenses.amount ?? 0)} invert />} />
              <StatCard loading={loading} label="Net profit" accent={netProfit < 0 ? 'warning' : 'success'}
                value={filtered ? NA : <MoneyDisplay amount={netProfit} size="kpi" />}
                footer={filtered ? NA_NOTE : 'Gross profit minus expenses'} />
              <StatCard loading={loading} label="Collected (verified)" accent="success"
                value={filtered ? NA : <MoneyDisplay amount={collected} size="kpi" />}
                footer={filtered ? NA_NOTE : <Delta bps={changeBps(collected, prevCollected)} />} />
              <StatCard loading={snap.loading} label="Outstanding credit" accent="warning"
                value={<MoneyDisplay amount={sn?.receivables.outstanding ?? 0} size="kpi" color="owed" />}
                footer={`${sn?.receivables.customers_owing ?? 0} customers owe`} />
              <StatCard loading={snap.loading} label="Overdue installments" accent="warning"
                value={<MoneyDisplay amount={sn?.overdue.overdue_amount ?? 0} size="kpi" color="owed" />}
                footer={`${sn?.overdue.plans_behind ?? 0} plans behind`} />
              <StatCard loading={snap.loading} label="Awaiting verification"
                value={NUM(sn?.pending.pending_count ?? 0)}
                footer={sn && sn.pending.pending_count > 0 ? `${formatMoney(sn.pending.pending_amount)} not counted yet` : 'Nothing pending'} />
            </Grid>

            <Panel title="Revenue over time" right={<span>{filtered ? 'filtered by product/category' : 'all sales'}</span>}>
              <TrendChart data={buildSeries(trend.data ?? [], f.range, r => r.revenue)} formatValue={formatMoney} formatAxis={formatCompactMoney} />
            </Panel>

            <Grid min={320}>
              <Panel title="Top selling products" right={<span>by units</span>}>
                <BarList rows={(brk.data?.top_products ?? []).map(t => ({ label: t.name, sub: `${t.model_code} · ${formatMoney(t.revenue)}`, value: t.units }))}
                  formatValue={v => `${v} sold`} />
              </Panel>
              <Panel title="Sales by category">
                <Donut slices={(brk.data?.by_category ?? []).map(c => ({ label: c.category_name, value: c.revenue }))} formatValue={formatCompactMoney} />
              </Panel>
            </Grid>

            <Grid min={320}>
              <Panel title="Sale type">
                <Donut slices={(brk.data?.by_sale_type ?? []).map(s => ({ label: SALE_TYPE_NAMES[s.sale_type] ?? s.sale_type, value: s.revenue }))} formatValue={formatCompactMoney} />
              </Panel>
              <Panel title="Money collected by method" right={<span>verified only</span>}>
                <Donut slices={methodTotals} formatValue={formatCompactMoney} />
              </Panel>
            </Grid>

            <Panel title="Busiest hours" right={peak && peak.sales > 0 ? <span>Peak: {formatHour(peak.hour)} ({peak.sales} sales)</span> : undefined}>
              <ColumnChart data={hours.map(h => ({ label: formatHour(h.hour), value: h.sales, sub: `${formatHour(h.hour)} · ${h.sales} sales · ${formatMoney(h.revenue)}` }))}
                formatValue={v => `${v} sales`} />
              <div style={{ height: 10 }} />
              <Heatmap cells={heat} />
            </Panel>
          </>
        )}

        <Grid min={320}>
          <Panel title="Upcoming & overdue dues" right={<span>{dueRows.length} records</span>} pad={false}>
            <DataTable columns={dueCols} rows={dueRows} rowKey={r => r.schedule_id} loading={duesLoading} pageSize={10}
              onDoubleClick={r => navigate(`/plans/${r.plan_id}`)} emptyMessage="No upcoming dues" />
          </Panel>
          <Panel title="Low stock alerts" right={<span>{lowRows.length} items</span>} pad={false}>
            <DataTable columns={stockCols} rows={lowRows} rowKey={r => r.product_id} loading={lowLoading} pageSize={10}
              onDoubleClick={r => navigate(`/products/${r.product_id}`)} emptyMessage="Stock levels look good" />
          </Panel>
        </Grid>
      </div>
    </div>
  );
}
