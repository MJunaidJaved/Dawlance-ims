import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { Button } from '@/components/base/Button.js';
import { formatDate } from '@/utils/format.js';
import { useQuery } from '@/hooks/useQuery.js';

interface Plan {
  id: string; status: string; start_date: string;
  financed_amount: number; advance_amount: number;
  installments_count: number; frequency: string; installment_amount: number;
  sale_no: string; customer_name: string | null;
  next_due_date: string | null; paid_amount: number;
}

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'error' | 'info'> = { active: 'info', completed: 'success', overdue: 'error', defaulted: 'error' };

const TREE: TreeGroup[] = [
  { key: 'filter', label: 'Filter', items: [
    { key: 'all',       label: 'All Plans' },
    { key: 'active',    label: 'Active' },
    { key: 'overdue',   label: 'Overdue' },
    { key: 'completed', label: 'Completed' },
  ]},
];

export function PlanListPage() {
  const navigate = useNavigate();
  const [treeFilter, setTreeFilter] = useState('all');
  const [selected, setSelected] = useState<Plan | null>(null);
  const { data, loading, refetch } = useQuery<Plan[]>('/api/installments');

  const rows = useMemo(() => {
    let list = Array.isArray(data) ? data : [];
    if (treeFilter !== 'all') list = list.filter(p => p.status === treeFilter);
    return list;
  }, [data, treeFilter]);

  const cols: Column<Plan>[] = [
    { key: 'sale',         header: 'Sale No',      width: 130, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span>, sortable: true },
    { key: 'customer',     header: 'Customer',     width: 150, render: r => r.customer_name ?? '--', sortable: true },
    { key: 'financed',     header: 'Financed',     width: 100, render: r => <MoneyDisplay amount={r.financed_amount} />, align: 'right' },
    { key: 'paid',         header: 'Paid',         width: 100, render: r => <MoneyDisplay amount={r.paid_amount} />, align: 'right' },
    { key: 'installments', header: 'Inst.',        width: 60,  render: r => r.installments_count },
    { key: 'next',         header: 'Next Due',     width: 90,  render: r => r.next_due_date ? formatDate(r.next_due_date) : '--', sortable: true },
    { key: 'status',       header: 'Status',       width: 80,  render: r => <Badge variant={STATUS_BADGE[r.status] ?? 'default'}>{r.status}</Badge>, sortable: true },
  ];

  return (
    <PageLayout
      actions={[
        { label: 'View Detail', disabled: !selected, onClick: () => selected && navigate(`/plans/${selected.id}`) },
        { label: 'Refresh', onClick: () => refetch() },
      ]}
      treeGroups={TREE}
      treeSelected={treeFilter}
      onTreeSelect={setTreeFilter}
      detailTitle={selected ? selected.sale_no : undefined}
      onDetailClose={() => setSelected(null)}
      detailContent={selected ? (
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '1px 0' }}>
          <DetailKV label="Sale No" value={selected.sale_no} />
          <DetailKV label="Customer" value={selected.customer_name ?? '--'} />
          <DetailKV label="Financed" value={<MoneyDisplay amount={selected.financed_amount} />} />
          <DetailKV label="Paid" value={<MoneyDisplay amount={selected.paid_amount} />} />
          <DetailKV label="Installments" value={selected.installments_count} />
          <DetailKV label="Frequency" value={selected.frequency} />
          <DetailKV label="Next Due" value={selected.next_due_date ? formatDate(selected.next_due_date) : '--'} />
          <DetailKV label="Status" value={<Badge variant={STATUS_BADGE[selected.status] ?? 'default'}>{selected.status}</Badge>} />
          <div style={{ gridColumn: '1/-1', marginTop: '10px' }}>
            <Button size="toolbar" onClick={() => navigate(`/plans/${selected.id}`)}>View Full Schedule</Button>
          </div>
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
        onDoubleClick={p => navigate(`/plans/${p.id}`)}
        emptyMessage="No installment plans found"
      />
    </PageLayout>
  );
}
