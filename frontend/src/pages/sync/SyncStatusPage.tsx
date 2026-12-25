import { FormLayout } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { StatCard } from '@/components/data/StatCard.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { usePermission } from '@/hooks/usePermission.js';
import { useState } from 'react';
import { formatDateTime } from '@/utils/format.js';
import { WebsiteLinkPanel } from './WebsiteLinkPanel.js';

interface SyncStatus {
  connection: 'not_configured' | 'online' | 'offline' | 'syncing';
  configured: boolean;
  failing_count: number;
  dead_count: number;
  parked_count: number;
  device_rejected: boolean;
  last_pull: string | null;
  last_error: string | null;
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

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  online: 'success', offline: 'error', syncing: 'warning', not_configured: 'default',
};
const STATUS_LABEL: Record<string, string> = { online: 'Online', offline: 'Offline', syncing: 'Syncing', not_configured: 'Not set up' };

export function SyncStatusPage() {
  const api = useApi();
  const { addToast } = useToast();
  const canForce = usePermission('setting.write');
  const [busy, setBusy] = useState(false);
  const { data: status, refetch: refetchStatus } = useQuery<SyncStatus>('/api/sync/status', 5_000);
  const { data: conflicts, refetch: refetchConflicts } = useQuery<SyncConflict[]>('/api/sync/conflicts', 5_000);

  async function forceSync() {
    setBusy(true);
    try { await api.post('/api/sync/force'); addToast('success', 'Sync finished'); refetchStatus(); refetchConflicts(); }
    catch { /* api layer toasted the reason */ } finally { setBusy(false); }
  }

  const syncStatus = status?.connection ?? 'not_configured';
  const conflictList = Array.isArray(conflicts) ? conflicts : [];

  return (
    <FormLayout actions={canForce ? [{ label: busy ? 'Syncing…' : 'Force Sync', primary: true, disabled: busy || status?.configured === false, onClick: forceSync }] : []}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '12px' }}>
        <StatCard label="Connection"     value={<Badge variant={STATUS_BADGE[syncStatus] ?? 'default'}>{STATUS_LABEL[syncStatus] ?? syncStatus}</Badge>} />
        <StatCard label="Outbox Queue"   value={String(status?.outbox_count ?? 0)} accent={status?.outbox_count ? 'warning' : 'success'} />
        <StatCard label="Last Push"      value={status?.last_push ? formatDateTime(status.last_push) : '—'} />
        <StatCard label="Open Conflicts" value={String(status?.conflict_count ?? 0)} accent={status?.conflict_count ? 'warning' : 'default'} />
      </div>

      <WebsiteLinkPanel />

      {status?.configured === false && (
        <div style={{ background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning)', padding: 10, marginBottom: 10, fontSize: 12 }}>
          Cloud sync is not set up on this PC, so everything is saved locally only. Use the Website link box above to connect it.
        </div>
      )}
      {(status?.dead_count ?? 0) > 0 && (
        <div style={{ background: 'var(--color-error-bg)', border: '1px solid var(--color-error)', padding: 10, marginBottom: 10, fontSize: 12 }}>
          {status!.dead_count} record(s) were refused by the cloud and will not be sent again. Nothing else is held up, but someone should look at these.
        </div>
      )}
      {(status?.parked_count ?? 0) > 0 && (
        <div style={{ background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning)', padding: 10, marginBottom: 10, fontSize: 12 }}>
          {status!.parked_count} record(s) from the cloud are waiting for related records to arrive. They are retried automatically.
        </div>
      )}
      {status?.last_error && (
        <div style={{ background: 'var(--color-error-bg)', border: '1px solid var(--color-error)', padding: 10, marginBottom: 10, fontSize: 12 }}>
          Last sync problem: {status.last_error}
        </div>
      )}

      {conflictList.length > 0 && (
        <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
          <div style={{ padding: '6px 10px', borderBottom: '1px solid var(--color-gray-200)', fontSize: '11px', fontWeight: 700, color: 'var(--color-gray-500)' }}>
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
