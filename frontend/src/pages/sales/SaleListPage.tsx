import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { DataTable, type Column, type ContextAction } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { Button } from '@/components/base/Button.js';
import { formatDate } from '@/utils/format.js';
import { useDebounce } from '@/hooks/useDebounce.js';
import { useQuery } from '@/hooks/useQuery.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';

interface Sale {
  id: string; sale_no: string; customer_name: string | null; sale_type: string;
  sale_date: string; total_payable: number; amount_paid: number; balance: number;
}

const SALE_BADGE: Record<string, 'success' | 'info' | 'warning'> = { cash: 'success', credit: 'info', installment: 'warning' };

const TREE: TreeGroup[] = [
  { key: 'type', label: 'Sale Type', items: [
    { key: 'all',         label: 'All Sales' },
    { key: 'cash',        label: 'Cash Sales' },
    { key: 'credit',      label: 'Udhaar Sales' },
    { key: 'installment', label: 'Qist Sales' },
  ]},
  { key: 'period', label: 'By Date', items: [
    { key: 'today',  label: 'Today' },
    { key: 'week',   label: 'This Week' },
    { key: 'month',  label: 'This Month' },
  ]},
];

function buildUrl(treeFilter: string): string {
  const params = new URLSearchParams();
  if (['cash', 'credit', 'installment'].includes(treeFilter)) {
    params.set('sale_type', treeFilter);
  } else if (['today', 'week', 'month'].includes(treeFilter)) {
    params.set('period', treeFilter);
  }
  const qs = params.toString();
  return `/api/sales${qs ? `?${qs}` : ''}`;
}

export function SaleListPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [treeFilter, setTreeFilter] = useState('all');
  const [selected, setSelected] = useState<Sale | null>(null);
  const [detailTab, setDetailTab] = useState('info');
  const debouncedSearch = useDebounce(search, 300);

  const { data, loading, refetch } = useQuery<Sale[]>(buildUrl(treeFilter));

  const rows = useMemo(() => {
    let list = Array.isArray(data) ? data : [];
    const q = debouncedSearch.toLowerCase();
    if (q) {
      list = list.filter(s =>
        s.sale_no.toLowerCase().includes(q) ||
        (s.customer_name ?? '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [data, debouncedSearch]);

  const cols: Column<Sale>[] = [
    { key: 'no',       header: 'Sale No',  width: 140, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span>, sortable: true },
    { key: 'customer', header: 'Customer', width: 160, render: r => <span style={{ fontSize: 14, fontWeight: 500 }}>{r.customer_name ?? 'Walk-in'}</span>, sortable: true },
    { key: 'type',     header: 'Type',     width: 100, render: r => <Badge variant={SALE_BADGE[r.sale_type] ?? 'default'}>{SALE_TYPE_LABELS[r.sale_type as keyof typeof SALE_TYPE_LABELS] ?? r.sale_type}</Badge>, sortable: true },
    { key: 'date',     header: 'Date',     width: 100, render: r => <span style={{ fontSize: 13 }}>{formatDate(r.sale_date)}</span>, sortable: true },
    { key: 'total',    header: 'Total',    width: 120, render: r => <MoneyDisplay amount={r.total_payable} />, align: 'right' },
    { key: 'paid',     header: 'Paid',     width: 120, render: r => <MoneyDisplay amount={r.amount_paid} color="paid" />, align: 'right' },
    { key: 'balance',  header: 'Balance',  width: 120, render: r => r.balance > 0 ? <MoneyDisplay amount={r.balance} color="owed" /> : <span style={{ color: 'var(--color-gray-400)', fontSize: 12 }}>Paid</span>, align: 'right', sortable: true },
  ];

  const contextActions: ContextAction<Sale>[] = [
    { label: 'View Detail',   onClick: s => navigate(`/sales/${s.id}`) },
    { label: 'Print Receipt', onClick: () => {} },
    { label: 'Record Payment', onClick: s => navigate(`/payments?sale=${s.id}`) },
  ];

  return (
    <PageLayout
      actions={[
        { label: '+ New Sale', primary: true, onClick: () => navigate('/') },
        { label: 'Print', disabled: !selected, onClick: () => {} },
        { label: 'Refresh', onClick: () => refetch() },
      ]}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search sales..."
      treeGroups={TREE}
      treeSelected={treeFilter}
      onTreeSelect={setTreeFilter}
      detailTitle={selected ? selected.sale_no : undefined}
      detailTabs={[{ key: 'info', label: 'Info' }, { key: 'items', label: 'Items' }, { key: 'payments', label: 'Payments' }]}
      activeDetailTab={detailTab}
      onDetailTabChange={setDetailTab}
      onDetailClose={() => setSelected(null)}
      detailActions={
        <>
          <Button size="toolbar" onClick={() => selected && navigate(`/sales/${selected.id}`)}>Full View</Button>
        </>
      }
      detailContent={selected ? (
        detailTab === 'info' ? (
          <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '1px 0' }}>
            <DetailKV label="Sale No" value={selected.sale_no} />
            <DetailKV label="Customer" value={selected.customer_name ?? 'Walk-in'} />
            <DetailKV label="Type" value={<Badge variant={SALE_BADGE[selected.sale_type] ?? 'default'}>{SALE_TYPE_LABELS[selected.sale_type as keyof typeof SALE_TYPE_LABELS] ?? selected.sale_type}</Badge>} />
            <DetailKV label="Date" value={formatDate(selected.sale_date)} />
            <DetailKV label="Total" value={<MoneyDisplay amount={selected.total_payable} />} />
            <DetailKV label="Paid" value={<MoneyDisplay amount={selected.amount_paid} color="paid" />} />
            <DetailKV label="Balance" value={<MoneyDisplay amount={selected.balance} color={selected.balance > 0 ? 'owed' : 'default'} />} />
          </div>
        ) : (
          <div style={{ padding: '10px', fontSize: '12px', color: 'var(--color-gray-500)' }}>
            Loading...
          </div>
        )
      ) : null}
    >
      <DataTable
        columns={cols}
        rows={rows}
        rowKey={r => r.id}
        loading={loading}
        selectedId={selected?.id}
        onSelect={row => setSelected(row)}
        onDoubleClick={s => navigate(`/sales/${s.id}`)}
        contextActions={contextActions}
        emptyMessage="No sales found"
      />
    </PageLayout>
  );
}
