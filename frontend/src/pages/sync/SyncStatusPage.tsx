import { FormLayout } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { StatCard } from '@/components/data/StatCard.js';
import { useQuery } from '@/hooks/useQuery.js';

interface SyncStatus {
  connection: 'online' | 'offline' | 'syncing';
  outbox_count: number;
  last_push: string | null;
  conflict_count: number;
}

interface SyncConflict {
  id: string;
  conflict_type: string;
  table_name: string;
  detected_at: string;
  status: string;
}

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'error'> = {
  online: 'success', offline: 'error', syncing: 'warning',
};

export function SyncStatusPage() {
  const { data: status } = useQuery<SyncStatus>('/api/sync/status');
  const { data: conflicts } = useQuery<SyncConflict[]>('/api/sync/conflicts');

  const syncStatus = status?.connection ?? 'offline';
  const conflictList = Array.isArray(conflicts) ? conflicts : [];

  return (
    <FormLayout actions={[{ label: 'Force Sync', primary: true, onClick: () => {} }]}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '12px' }}>
        <StatCard label="Connection"     value={<Badge variant={STATUS_BADGE[syncStatus] ?? 'default'}>{syncStatus}</Badge>} />
        <StatCard label="Outbox Queue"   value={String(status?.outbox_count ?? 0)} accent={status?.outbox_count ? 'warning' : 'success'} />
        <StatCard label="Last Push"      value={status?.last_push ? status.last_push.slice(0, 10) : '—'} />
        <StatCard label="Open Conflicts" value={String(status?.conflict_count ?? 0)} accent={status?.conflict_count ? 'warning' : 'default'} />
      </div>

      {conflictList.length > 0 && (
        <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
          <div style={{ padding: '6px 10px', borderBottom: '1px solid var(--color-gray-200)', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-gray-500)' }}>
            Open Conflicts
          </div>
          {conflictList.map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', padding: '8px 10px', borderBottom: '1px solid var(--color-gray-100)', gap: '12px' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '12px', fontWeight: 600 }}>{c.conflict_type}</div>
                <div style={{ fontSize: '11px', color: 'var(--color-gray-500)' }}>{c.table_name} · {c.detected_at.slice(0, 10)}</div>
              </div>
              <Badge variant="error">{c.status}</Badge>
            </div>
          ))}
        </div>
      )}

      {conflictList.length === 0 && (
        <div style={{ padding: '20px', color: 'var(--color-gray-400)', fontSize: '12px', textAlign: 'center', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
          No open conflicts
        </div>
      )}
    </FormLayout>
  );
}
