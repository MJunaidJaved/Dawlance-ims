import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { formatDate } from '@/utils/format.js';
import { useQuery } from '@/hooks/useQuery.js';

interface Purchase { id: string; purchase_no: string; supplier_name: string | null; purchase_date: string; total_amount: number; item_count: number; }

const TREE: TreeGroup[] = [
  { key: 'period', label: 'Period', items: [
    { key: 'all',   label: 'All Purchases' },
    { key: 'today', label: 'Today' },
    { key: 'month', label: 'This Month' },
  ]},
];

export function PurchaseListPage() {
  const navigate = useNavigate();
  const [treeFilter, setTreeFilter] = useState('all');
  const [selected, setSelected] = useState<Purchase | null>(null);
  const { data, loading, refetch } = useQuery<Purchase[]>('/api/purchases');

  const rows = useMemo(() => {
    let list = Array.isArray(data) ? data : [];
    if (treeFilter === 'today') {
      const today = new Date().toISOString().slice(0, 10);
      list = list.filter(p => p.purchase_date === today);
    } else if (treeFilter === 'month') {
      const ym = new Date().toISOString().slice(0, 7);
      list = list.filter(p => p.purchase_date.startsWith(ym));
    }
    return list;
  }, [data, treeFilter]);

  const cols: Column<Purchase>[] = [
    { key: 'no',       header: 'Purchase No', width: 140, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.purchase_no}</span>, sortable: true },
    { key: 'supplier', header: 'Supplier',    width: 150, render: r => r.supplier_name ?? '--', sortable: true },
    { key: 'date',     header: 'Date',        width: 90,  render: r => formatDate(r.purchase_date), sortable: true },
    { key: 'items',    header: 'Items',       width: 50,  render: r => r.item_count },
    { key: 'total',    header: 'Total',       width: 110, render: r => <MoneyDisplay amount={r.total_amount} />, align: 'right' },
  ];

  return (
    <PageLayout
      actions={[
        { label: '+ New Purchase', primary: true, onClick: () => navigate('/purchases/new') },
        { label: 'View Detail', disabled: !selected, onClick: () => selected && navigate(`/purchases/${selected.id}`) },
        { label: 'Refresh', onClick: () => refetch() },
      ]}
      treeGroups={TREE}
      treeSelected={treeFilter}
      onTreeSelect={setTreeFilter}
      detailTitle={selected?.purchase_no}
      onDetailClose={() => setSelected(null)}
      detailContent={selected ? (
        <div>
          <DetailKV label="Purchase No" value={selected.purchase_no} />
          <DetailKV label="Supplier"    value={selected.supplier_name ?? '--'} />
          <DetailKV label="Date"        value={formatDate(selected.purchase_date)} />
          <DetailKV label="Items"       value={selected.item_count} />
          <DetailKV label="Total"       value={<MoneyDisplay amount={selected.total_amount} />} />
        </div>
      ) : null}
    >
      <DataTable
        columns={cols}
        rows={rows}
        rowKey={r => r.id}
        loading={loading}
        selectedId={selected?.id}
        onSelect={row => setSelected(row)}
        onDoubleClick={p => navigate(`/purchases/${p.id}`)}
        emptyMessage="No purchases found"
      />
    </PageLayout>
  );
}
