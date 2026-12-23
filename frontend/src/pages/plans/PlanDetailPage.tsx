import { useParams, useNavigate } from 'react-router-dom';
import { FormLayout, DetailKV } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { StatCard } from '@/components/data/StatCard.js';
import { formatDate } from '@/utils/format.js';
import { useQuery } from '@/hooks/useQuery.js';

interface PlanDetail {
  id: string;
  plan_no: string;
  customer_name: string;
  sale_no: string;
  status: string;
  total_amount: number;
  paid_amount: number;
  remaining: number;
  paid_count: number;
  total_count: number;
}

interface Installment {
  id: string;
  seq_no: number;
  due_date: string;
  amount_due: number;
  amount_paid: number;
  status: string;
}

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  paid: 'success', upcoming: 'default', overdue: 'error',
};

export function PlanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const { data: plan, loading, error, refetch } = useQuery<PlanDetail>(id ? `/api/installments/${id}` : null);
  const { data: schedule, loading: schedLoading } = useQuery<Installment[]>(id ? `/api/installments/${id}/schedule` : null);

  const cols: Column<Installment>[] = [
    { key: 'no',     header: '#',        width: 40,  render: r => r.seq_no },
    { key: 'due',    header: 'Due Date', width: 90,  render: r => <span style={{ fontSize: 14 }}>{formatDate(r.due_date)}</span>, sortable: true },
    { key: 'amount', header: 'Due',      width: 110, render: r => <MoneyDisplay amount={r.amount_due} />, align: 'right' },
    { key: 'paid',   header: 'Paid',     width: 110, render: r => <MoneyDisplay amount={r.amount_paid} />, align: 'right' },
    { key: 'status', header: 'Status',   width: 80,  render: r => <Badge variant={STATUS_BADGE[r.status] ?? 'default'}>{r.status}</Badge> },
  ];

  if (loading) return (
    <FormLayout actions={[{ label: 'Back to Plans', onClick: () => navigate('/plans') }]}>
      <div style={{ padding: 16, fontSize: 13, color: 'var(--color-gray-500)' }}>Loading plan...</div>
    </FormLayout>
  );

  if (error || !plan) return (
    <FormLayout actions={[{ label: 'Back to Plans', onClick: () => navigate('/plans') }]}>
      <div style={{ padding: 16, fontSize: 13, color: 'var(--color-error)' }}>
        Could not load plan.{' '}
        <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>Retry</button>
      </div>
    </FormLayout>
  );

  return (
    <FormLayout
      actions={[
        { label: 'Back to Plans', onClick: () => navigate('/plans') },
        { label: 'Record Payment', primary: true, onClick: () => navigate('/payments/new') },
        { label: 'Print Schedule', onClick: () => {} },
      ]}
    >
      <div style={{ display: 'flex', gap: '16px', marginBottom: '12px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '1px 0', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '10px', minWidth: '220px' }}>
          <DetailKV label="Plan No"   value={plan.plan_no} />
          <DetailKV label="Customer"  value={plan.customer_name} />
          <DetailKV label="Sale No"   value={plan.sale_no} />
          <DetailKV label="Status"    value={<Badge variant="info">{plan.status}</Badge>} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', flex: 1, alignContent: 'start' }}>
          <StatCard label="Total Amount"  value={<MoneyDisplay amount={plan.total_amount} size="kpi" />} />
          <StatCard label="Paid"          value={<MoneyDisplay amount={plan.paid_amount}  size="kpi" />} accent="success" />
          <StatCard label="Remaining"     value={<MoneyDisplay amount={plan.remaining}    size="kpi" />} accent={plan.remaining > 0 ? 'warning' : 'default'} />
          <StatCard label="Installments"  value={`${plan.paid_count} / ${plan.total_count}`} accent="default" />
        </div>
      </div>
      <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
        <div style={{ padding: '6px 10px', borderBottom: '1px solid var(--color-gray-200)', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-gray-500)' }}>
          Installment Schedule
        </div>
        <DataTable columns={cols} rows={Array.isArray(schedule) ? schedule : []} rowKey={r => r.id} loading={schedLoading} emptyMessage="No schedule yet" />
      </div>
    </FormLayout>
  );
}
