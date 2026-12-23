import { useNavigate } from 'react-router-dom';
import { StatCard } from '@/components/data/StatCard.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { Badge } from '@/components/base/Badge.js';
import { useQuery } from '@/hooks/useQuery.js';
import { formatDate } from '@/utils/format.js';
import styles from './DashboardPage.module.css';

interface DashboardSummary {
  today_sales_count: number;
  today_sales_amount: number;
  outstanding_credit: number;
  active_installments: number;
  low_stock_count: number;
}

interface TodaySale {
  id: string;
  sale_no: string;
  customer_name: string | null;
  total_payable: number;
  sale_type: string;
  created_at: string;
}

interface UpcomingDue {
  schedule_id: string;
  plan_id: string;
  customer_name: string;
  due_date: string;
  amount_due: number;
  seq_no: number;
}

interface LowStockItem {
  product_id: string;
  product_name: string;
  model_number: string | null;
  category_name: string;
  qty_on_hand: number;
}

function daysFromToday(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dateStr);
  due.setHours(0, 0, 0, 0);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

export function DashboardPage() {
  const navigate = useNavigate();

  const { data: summary, loading: summaryLoading, error: summaryError, refetch: refetchSummary } =
    useQuery<DashboardSummary>('/api/dashboard/summary');
  const { data: todaySales, loading: salesLoading } =
    useQuery<TodaySale[]>('/api/dashboard/today-sales');
  const { data: dues, loading: duesLoading } =
    useQuery<UpcomingDue[]>('/api/dashboard/upcoming-dues');
  const { data: lowStock, loading: lowStockLoading } =
    useQuery<LowStockItem[]>('/api/dashboard/low-stock');

  const saleCols: Column<TodaySale>[] = [
    { key: 'no',   header: 'Sale No',  width: 130, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span> },
    { key: 'cust', header: 'Customer', render: r => <span style={{ fontSize: 13 }}>{r.customer_name ?? 'Walk-in'}</span> },
    { key: 'type', header: 'Type',     width: 90,  render: r => <Badge variant="default">{r.sale_type}</Badge> },
    { key: 'amt',  header: 'Amount',   width: 110, render: r => <MoneyDisplay amount={r.total_payable} />, align: 'right' },
  ];

  const dueCols: Column<UpcomingDue>[] = [
    { key: 'cust', header: 'Customer', render: r => <span style={{ fontSize: 13 }}>{r.customer_name}</span> },
    { key: 'date', header: 'Due Date', width: 90, render: r => {
      const days = daysFromToday(r.due_date);
      const color = days < 0 ? 'var(--color-error)' : days <= 3 ? 'var(--color-warning)' : 'inherit';
      return <span style={{ color, fontWeight: days <= 3 ? 600 : 400, fontSize: 13 }}>{formatDate(r.due_date)}</span>;
    }},
    { key: 'days', header: '', width: 60, render: r => {
      const days = daysFromToday(r.due_date);
      if (days < 0) return <Badge variant="error">Overdue</Badge>;
      if (days === 0) return <Badge variant="warning">Today</Badge>;
      return <span style={{ color: 'var(--color-gray-500)', fontSize: 12 }}>+{days}d</span>;
    }},
    { key: 'amt',  header: 'Amount',   width: 100, render: r => <MoneyDisplay amount={r.amount_due} color="owed" />, align: 'right' },
  ];

  const stockCols: Column<LowStockItem>[] = [
    { key: 'name', header: 'Product', render: r => (
      <div>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{r.product_name}</div>
        {r.model_number && <div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>{r.model_number}</div>}
      </div>
    )},
    { key: 'cat',  header: 'Category', width: 90,  render: r => <span style={{ fontSize: 12, color: 'var(--color-gray-600)' }}>{r.category_name}</span> },
    { key: 'qty',  header: 'Stock',    width: 60,
      render: r => <span style={{ fontSize: 14, fontWeight: 700, color: r.qty_on_hand === 0 ? 'var(--color-error)' : 'var(--color-warning)' }}>{r.qty_on_hand}</span>,
      align: 'center' },
  ];

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <span className={styles.toolbarTitle}>Dashboard</span>
      </div>
      <div className={styles.body}>
        {summaryError ? (
          <div style={{ padding: '10px 0', color: 'var(--color-error)', fontSize: 12 }}>
            Could not load summary.{' '}
            <button onClick={refetchSummary} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>Retry</button>
          </div>
        ) : (
          <div className={styles.kpiRow}>
            <StatCard loading={summaryLoading} label="Today's Sales"
              value={<span style={{ fontSize: 24, fontWeight: 700 }}>{summary?.today_sales_count ?? 0}</span>}
              footer={summary ? undefined : ''}
              accent="primary" />
            <StatCard loading={summaryLoading} label="Today's Revenue"
              value={<MoneyDisplay amount={summary?.today_sales_amount ?? 0} size="kpi" />}
              accent="primary" />
            <StatCard loading={summaryLoading} label="Outstanding Credit"
              value={<MoneyDisplay amount={summary?.outstanding_credit ?? 0} size="kpi" color="owed" />}
              accent="warning" />
            <StatCard loading={summaryLoading} label="Active Installments"
              value={<span style={{ fontSize: 24, fontWeight: 700 }}>{summary?.active_installments ?? 0}</span>}
              accent="default" />
          </div>
        )}

        <div className={styles.panels}>
          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <span className={styles.panelTitle}>Today's Sales</span>
              <span style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>{(Array.isArray(todaySales) ? todaySales : []).length} records</span>
            </div>
            <div className={styles.panelBody}>
              <DataTable
                columns={saleCols}
                rows={Array.isArray(todaySales) ? todaySales : []}
                rowKey={r => r.id}
                loading={salesLoading}
                pageSize={20}
                onDoubleClick={r => navigate(`/sales/${r.id}`)}
                emptyMessage="No sales today yet"
              />
            </div>
          </div>

          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <span className={styles.panelTitle}>Upcoming Dues</span>
              <span style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>{(Array.isArray(dues) ? dues : []).length} records</span>
            </div>
            <div className={styles.panelBody}>
              <DataTable
                columns={dueCols}
                rows={Array.isArray(dues) ? dues : []}
                rowKey={r => r.schedule_id}
                loading={duesLoading}
                pageSize={20}
                onDoubleClick={r => navigate(`/installments/${r.plan_id}`)}
                emptyMessage="No upcoming dues"
              />
            </div>
          </div>

          <div className={styles.panel}>
            <div className={styles.panelHeader}>
              <span className={styles.panelTitle}>Low Stock Alerts</span>
              <span style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>{(Array.isArray(lowStock) ? lowStock : []).length} items</span>
            </div>
            <div className={styles.panelBody}>
              <DataTable
                columns={stockCols}
                rows={Array.isArray(lowStock) ? lowStock : []}
                rowKey={r => r.product_id}
                loading={lowStockLoading}
                pageSize={20}
                onDoubleClick={r => navigate(`/products/${r.product_id}`)}
                emptyMessage="Stock levels look good"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
