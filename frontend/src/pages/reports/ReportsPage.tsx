import { useState } from 'react';
import { PageLayout } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { StatCard } from '@/components/data/StatCard.js';
import { Button } from '@/components/base/Button.js';
import { formatDate, formatMoney } from '@/utils/format.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';

type ReportType = 'sales' | 'credit' | 'stock';

interface SalesRow {
  id: string; sale_no: string; sale_type: string; sale_date: string;
  total_payable: number; customer_name: string | null; amount_paid: number; balance: number;
}

interface CreditRow {
  customer_id: string; full_name: string; balance: number;
}

interface StockRow {
  product_id: string; model_code: string; name: string; qty_on_hand: number;
}

const TREE: TreeGroup[] = [
  { key: 'type', label: 'Reports', items: [
    { key: 'sales', label: 'Sales Report' },
    { key: 'credit', label: 'Outstanding Credit' },
    { key: 'stock', label: 'Stock On Hand' },
  ]},
];

const SALE_BADGE: Record<string, 'success' | 'info' | 'warning'> = { cash: 'success', credit: 'info', installment: 'warning' };

function todayStr(): string { return new Date().toISOString().slice(0, 10); }
function monthStart(): string { const d = new Date(); d.setDate(1); return d.toISOString().slice(0, 10); }

export function ReportsPage() {
  const api = useApi();
  const { addToast } = useToast();
  const [report, setReport] = useState<ReportType>('sales');
  const [dateFrom, setDateFrom] = useState(monthStart);
  const [dateTo, setDateTo] = useState(todayStr);
  const [loading, setLoading] = useState(false);

  const [salesData, setSalesData] = useState<SalesRow[] | null>(null);
  const [creditData, setCreditData] = useState<CreditRow[] | null>(null);
  const [stockData, setStockData] = useState<StockRow[] | null>(null);

  async function generate() {
    setLoading(true);
    try {
      if (report === 'sales') {
        const rows = await api.get<SalesRow[]>(`/api/reports/sales?from=${dateFrom}&to=${dateTo}`);
        setSalesData(rows);
        setCreditData(null); setStockData(null);
      } else if (report === 'credit') {
        const rows = await api.get<CreditRow[]>('/api/reports/customer-balances');
        setCreditData(rows.filter(r => r.balance > 0));
        setSalesData(null); setStockData(null);
      } else {
        const rows = await api.get<StockRow[]>('/api/reports/stock-on-hand');
        setStockData(rows);
        setSalesData(null); setCreditData(null);
      }
    } catch {
      addToast('error', 'Failed to generate report');
    } finally {
      setLoading(false);
    }
  }

  function handlePrint() {
    window.print();
  }

  const salesCols: Column<SalesRow>[] = [
    { key: 'no',   header: 'Sale No',  width: 140, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span> },
    { key: 'date', header: 'Date',     width: 100, render: r => <span style={{ fontSize: 13 }}>{formatDate(r.sale_date)}</span> },
    { key: 'cust', header: 'Customer', render: r => <span style={{ fontSize: 13 }}>{r.customer_name ?? 'Walk-in'}</span> },
    { key: 'type', header: 'Type',     width: 100, render: r => <Badge variant={SALE_BADGE[r.sale_type] ?? 'default'}>{SALE_TYPE_LABELS[r.sale_type as keyof typeof SALE_TYPE_LABELS] ?? r.sale_type}</Badge> },
    { key: 'total', header: 'Total',   width: 120, render: r => <MoneyDisplay amount={r.total_payable} />, align: 'right' },
    { key: 'paid', header: 'Paid',     width: 120, render: r => <MoneyDisplay amount={r.amount_paid} color="paid" />, align: 'right' },
    { key: 'bal',  header: 'Balance',  width: 120, render: r => r.balance > 0 ? <MoneyDisplay amount={r.balance} color="owed" /> : <span style={{ color: 'var(--color-gray-400)', fontSize: 12 }}>Paid</span>, align: 'right' },
  ];

  const creditCols: Column<CreditRow>[] = [
    { key: 'name', header: 'Customer', render: r => <span style={{ fontSize: 14, fontWeight: 500 }}>{r.full_name}</span> },
    { key: 'bal',  header: 'Outstanding', width: 150, render: r => <MoneyDisplay amount={r.balance} color="owed" />, align: 'right' },
  ];

  const stockCols: Column<StockRow>[] = [
    { key: 'code', header: 'Model',  width: 120, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.model_code}</span> },
    { key: 'name', header: 'Product', render: r => <span style={{ fontSize: 13 }}>{r.name}</span> },
    { key: 'qty',  header: 'Stock',   width: 80, render: r => <span style={{ fontSize: 14, fontWeight: 700, color: r.qty_on_hand === 0 ? 'var(--color-error)' : r.qty_on_hand <= 5 ? 'var(--color-warning)' : 'inherit' }}>{r.qty_on_hand}</span>, align: 'center' },
  ];

  const hasData = salesData || creditData || stockData;

  return (
    <PageLayout
      treeGroups={TREE}
      treeSelected={report}
      onTreeSelect={k => setReport(k as ReportType)}
      actions={[
        { label: 'Generate Report', primary: true, onClick: generate, disabled: loading },
        { label: 'Print', onClick: handlePrint, disabled: !hasData },
      ]}
    >
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Controls */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>
            {report === 'sales' ? 'Sales Report' : report === 'credit' ? 'Outstanding Credit' : 'Stock On Hand'}
          </div>
          <span style={{ flex: 1 }} />
          {report === 'sales' && (
            <>
              <div>
                <label style={{ fontSize: 11, color: 'var(--color-gray-500)', display: 'block', marginBottom: 2 }}>From</label>
                <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} style={{ fontSize: 13, padding: '4px 8px', border: '1px solid var(--color-gray-300)' }} />
              </div>
              <div>
                <label style={{ fontSize: 11, color: 'var(--color-gray-500)', display: 'block', marginBottom: 2 }}>To</label>
                <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} style={{ fontSize: 13, padding: '4px 8px', border: '1px solid var(--color-gray-300)' }} />
              </div>
            </>
          )}
          <Button variant="primary" onClick={generate} disabled={loading}>
            {loading ? 'Generating...' : 'Generate'}
          </Button>
        </div>

        {/* Summary cards */}
        {salesData && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            <StatCard label="Total Sales" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{salesData.length}</span>} />
            <StatCard label="Revenue" value={formatMoney(salesData.reduce((s, r) => s + r.total_payable, 0))} accent="primary" />
            <StatCard label="Collected" value={formatMoney(salesData.reduce((s, r) => s + r.amount_paid, 0))} accent="success" />
            <StatCard label="Outstanding" value={formatMoney(salesData.reduce((s, r) => s + r.balance, 0))} accent="warning" />
          </div>
        )}

        {creditData && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <StatCard label="Customers with Balance" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{creditData.length}</span>} />
            <StatCard label="Total Outstanding" value={formatMoney(creditData.reduce((s, r) => s + r.balance, 0))} accent="warning" />
          </div>
        )}

        {stockData && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <StatCard label="Total Products" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{stockData.length}</span>} />
            <StatCard label="In Stock" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{stockData.filter(r => r.qty_on_hand > 0).length}</span>} accent="success" />
            <StatCard label="Out of Stock" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{stockData.filter(r => r.qty_on_hand === 0).length}</span>} accent="warning" />
          </div>
        )}

        {/* Data table */}
        {salesData && (
          <DataTable columns={salesCols} rows={salesData} rowKey={r => r.id} emptyMessage="No sales in this period" />
        )}
        {creditData && (
          <DataTable columns={creditCols} rows={creditData} rowKey={r => r.customer_id} emptyMessage="No outstanding credit" />
        )}
        {stockData && (
          <DataTable columns={stockCols} rows={stockData} rowKey={r => r.product_id} emptyMessage="No products found" />
        )}

        {!hasData && !loading && (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--color-gray-400)', fontSize: 14 }}>
            Select a report type and click Generate to view data.
          </div>
        )}
      </div>
    </PageLayout>
  );
}
