import { useState } from 'react';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { StatCard } from '@/components/data/StatCard.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { usePermission } from '@/hooks/usePermission.js';

export function DayClosingPage() {
  const api = useApi();
  const { addToast } = useToast();
  const canClose = usePermission('closing.create');
  const [loading, setLoading] = useState(false);
  const [closed, setClosed] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '12px' }}>
        <StatCard label="Sales Today"          value={<MoneyDisplay amount={34500000} size="kpi" />} accent="default" />
        <StatCard label="Cash Collected"       value={<MoneyDisplay amount={28000000} size="kpi" />} accent="success" />
        <StatCard label="Pending Verification" value="4" accent="warning" />
        <StatCard label="Status"               value={closed ? <Badge variant="success">Closed</Badge> : <Badge variant="warning">Open</Badge>} />
      </div>

      <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '12px', maxWidth: '400px' }}>
        <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-gray-500)', marginBottom: '8px' }}>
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
    </FormLayout>
  );
}
