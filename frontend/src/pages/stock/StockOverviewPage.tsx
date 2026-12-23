import { useState } from 'react';
import { PageLayout } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { Badge } from '@/components/base/Badge.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useQuery } from '@/hooks/useQuery.js';

interface StockRow {
  product_id: string;
  product_name: string;
  model_code: string;
  category_name: string;
  branch_name: string;
  qty_on_hand: number;
  unit_cost: number;
}

const TREE: TreeGroup[] = [
  { key: 'filter', label: 'Filter', items: [
    { key: 'all',      label: 'All Products' },
    { key: 'in-stock', label: 'In Stock' },
    { key: 'low',      label: 'Low Stock' },
    { key: 'out',      label: 'Out of Stock' },
  ]},
];

export function StockOverviewPage() {
  const { data, loading, error, refetch } = useQuery<StockRow[]>('/api/inventory/stock?details=1');
  const [treeFilter, setTreeFilter] = useState('all');

  const allRows = Array.isArray(data) ? data : [];
  const rows = allRows.filter(r => {
    if (treeFilter === 'in-stock') return r.qty_on_hand > 2;
    if (treeFilter === 'low')      return r.qty_on_hand > 0 && r.qty_on_hand <= 2;
    if (treeFilter === 'out')      return r.qty_on_hand === 0;
    return true;
  });

  const cols: Column<StockRow>[] = [
    { key: 'model',    header: 'Model',       width: 90,  render: r => r.model_code, sortable: true },
    { key: 'name',     header: 'Product',                 render: r => r.product_name, sortable: true },
    { key: 'category', header: 'Category',    width: 110, render: r => r.category_name },
    { key: 'branch',   header: 'Branch',      width: 110, render: r => r.branch_name },
    { key: 'qty',      header: 'On Hand',     width: 80,  render: r => (
      <span style={{ color: r.qty_on_hand === 0 ? 'var(--color-error)' : r.qty_on_hand <= 2 ? 'var(--color-warning)' : 'inherit', fontWeight: 600 }}>
        {r.qty_on_hand}
        {r.qty_on_hand === 0 && <Badge variant="error" style={{ marginLeft: '6px' }}>Out</Badge>}
        {r.qty_on_hand > 0 && r.qty_on_hand <= 2 && <Badge variant="warning" style={{ marginLeft: '6px' }}>Low</Badge>}
      </span>
    ), align: 'right' },
    { key: 'cost',     header: 'Unit Cost',   width: 100, render: r => <MoneyDisplay amount={Number(r.unit_cost) || 0} />, align: 'right' },
    { key: 'value',    header: 'Total Value', width: 110, render: r => <MoneyDisplay amount={(Number(r.qty_on_hand) || 0) * (Number(r.unit_cost) || 0)} />, align: 'right' },
  ];

  return (
    <PageLayout
      actions={[{ label: 'Refresh', onClick: () => refetch() }]}
      treeGroups={TREE}
      treeSelected={treeFilter}
      onTreeSelect={setTreeFilter}
    >
      {error ? (
        <div style={{ padding: 16, color: 'var(--color-error)', fontSize: 12 }}>
          Could not load stock data.{' '}
          <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>Retry</button>
        </div>
      ) : (
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={r => r.product_id}
          loading={loading}
          emptyMessage={loading ? '' : 'No stock records found'}
        />
      )}
    </PageLayout>
  );
}
