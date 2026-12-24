import { useState } from 'react';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { StatCard } from '@/components/data/StatCard.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { usePermission } from '@/hooks/usePermission.js';
import { useQuery } from '@/hooks/useQuery.js';
import { ClosingHistoryView } from '@/pages/reports/reportViews.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { formatMoney, localToday } from '@/utils/format.js';
import type { Overview } from '@/types/analytics.js';

export function DayClosingPage() {
  const api = useApi();
  const { addToast } = useToast();
  const canClose = usePermission('closing.create');
  const [loading, setLoading] = useState(false);
  const [closed, setClosed] = useState(false);
  const today = localToday();
  const f = useReportFilters('today');
  const { data: ov, loading: ovLoading } = useQuery<Overview>(`/api/analytics/overview?from=${today}&to=${today}`, 15_000);
  const collected = (ov?.collections ?? []).reduce((s, r) => s + r.amount, 0);
  const cashCollected = (ov?.collections ?? []).filter(r => r.method === 'cash').reduce((s, r) => s + r.amount, 0);

  async function handleClose() {
    setLoading(true);
    try {
      await api.post('/api/closings', { closing_date: today });
      addToast('success', 'Day closed successfully');
      setClosed(true);
    } finally { setLoading(false); }
  }

  return (
    <FormLayout
      actions={canClose && !closed ? [{ label: loading ? 'Closing...' : 'Close Day', primary: true, disabled: loading, onClick: handleClose }] : []}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', marginBottom: '12px' }}>
        <StatCard loading={ovLoading} label="Sales Today"          value={<MoneyDisplay amount={ov?.totals.revenue ?? 0} size="kpi" />} footer={`${ov?.totals.sales_count ?? 0} sales`} />
        <StatCard loading={ovLoading} label="Cash Collected"       value={<MoneyDisplay amount={cashCollected} size="kpi" />} accent="success" footer={`All methods: ${formatMoney(collected)}`} />
        <StatCard loading={ovLoading} label="Pending Verification" value={String(ov?.pending.pending_count ?? 0)} accent="warning" footer="Not counted until verified" />
        <StatCard label="Status"               value={closed ? <Badge variant="success">Closed</Badge> : <Badge variant="warning">Open</Badge>} />
      </div>

      <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '12px', maxWidth: '400px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--color-gray-500)', marginBottom: '8px' }}>
          Day: {today}
        </div>
        {closed ? (
          <Badge variant="success">Day is closed</Badge>
        ) : canClose ? (
          <div style={{ fontSize: '12px', color: 'var(--color-gray-600)' }}>
            Closing the day locks all transactions for {today}. You can reopen with owner approval.
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: 'var(--color-gray-400)' }}>
            You need closing permission to close the day.
          </div>
        )}
      </div>
      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Closing history</div>
        <ClosingHistoryView f={f} />
      </div>
    </FormLayout>
  );
}
