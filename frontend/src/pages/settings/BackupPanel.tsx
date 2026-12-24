import { useRef, useState } from 'react';
import { Button } from '@/components/base/Button.js';
import { Badge } from '@/components/base/Badge.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useToast } from '@/hooks/useToast.js';
import { getApiBase } from '@/utils/constants.js';
import { formatDateTime } from '@/utils/format.js';

interface BackupInfo { name: string; kind: 'auto' | 'manual' | 'safety'; size_bytes: number; created_at: string }
interface Status { supported: boolean; backups: BackupInfo[]; last_backup_at: string | null; pending_restore: boolean; retention: number }

const KIND: Record<BackupInfo['kind'], string> = { auto: 'Automatic', manual: 'Manual', safety: 'Before restore' };

function mb(bytes: number): string {
  const tenths = Math.round((bytes * 10) / (1024 * 1024));
  return `${Math.floor(tenths / 10)}.${tenths % 10} MB`;
}

/** Hours since an ISO time, floored. */
function hoursAgo(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 3_600_000));
}

export function BackupPanel() {
  const api = useApi();
  const { token, deviceId } = useAuth();
  const { addToast } = useToast();
  const { data, loading, refetch } = useQuery<Status>('/api/backups', 0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (loading) return <div style={{ padding: 16, fontSize: 12 }}>Loading…</div>;
  if (!data || data.supported === false) {
    return (
      <div style={{ padding: 16, fontSize: 13, maxWidth: 520 }}>
        <b>Backups are handled by the cloud.</b>
        <p style={{ marginTop: 6, color: 'var(--color-gray-600)' }}>
          This is the web version, which stores data in the cloud database. Backups of that database are managed by the database host.
          Automatic and manual backups are available on the branch PC (desktop app).
        </p>
      </div>
    );
  }

  const age = data.last_backup_at ? hoursAgo(data.last_backup_at) : null;
  const health = age === null ? { v: 'error' as const, t: 'No backup yet' }
    : age <= 26 ? { v: 'success' as const, t: 'Up to date' }
    : age <= 72 ? { v: 'warning' as const, t: 'Falling behind' }
    : { v: 'error' as const, t: 'Out of date' };

  async function backupNow() {
    setBusy(true);
    try { await api.post('/api/backups'); addToast('success', 'Backup created'); refetch(); } catch { /* toasted */ } finally { setBusy(false); }
  }

  async function download(name: string) {
    try {
      const res = await fetch(`${getApiBase()}/api/backups/${encodeURIComponent(name)}/download`, {
        headers: { Authorization: `Bearer ${token ?? ''}`, ...(deviceId ? { 'X-Device-Id': deviceId } : {}) },
      });
      if (!res.ok) throw new Error('Download failed');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    } catch { addToast('error', 'Could not download the backup'); }
  }

  async function restore(file: File) {
    if (!window.confirm(`Restore from "${file.name}"?\n\nThe current data is saved as a safety backup first. The restore is applied the next time the app starts, and everything entered since this backup was taken will be replaced.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`${getApiBase()}/api/backups/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token ?? ''}`, ...(deviceId ? { 'X-Device-Id': deviceId } : {}) },
        body: file,
      });
      const json = await res.json() as { data?: { sales: number }; error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? 'Restore failed');
      addToast('success', `Backup accepted (${json.data?.sales ?? 0} sales). Close and reopen the app to finish.`);
      refetch();
    } catch (e) { addToast('error', e instanceof Error ? e.message : 'Restore failed'); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  }

  async function cancelRestore() {
    try { await api.del('/api/backups/restore'); addToast('success', 'Pending restore cancelled'); refetch(); } catch { /* toasted */ }
  }

  return (
    <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Badge variant={health.v}>{health.t}</Badge>
        <span style={{ fontSize: 12, color: 'var(--color-gray-600)' }}>
          {data.last_backup_at ? `Last backup: ${formatDateTime(data.last_backup_at)} (${age}h ago)` : 'Nothing has been backed up on this PC yet.'}
        </span>
        <span style={{ flex: 1 }} />
        <Button onClick={backupNow} disabled={busy}>Back up now</Button>
        <Button variant="secondary" disabled={busy} onClick={() => fileRef.current?.click()}>Restore from file…</Button>
        <input ref={fileRef} type="file" accept=".db,.sqlite" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void restore(f); }} />
      </div>

      {data.pending_restore && (
        <div style={{ background: 'var(--color-warning-bg)', border: '1px solid var(--color-warning)', padding: 10, fontSize: 12, display: 'flex', gap: 10, alignItems: 'center' }}>
          <span><b>A restore is waiting.</b> Close and reopen the app to apply it.</span>
          <Button variant="secondary" onClick={cancelRestore}>Cancel restore</Button>
        </div>
      )}

      <div style={{ fontSize: 12, color: 'var(--color-gray-600)' }}>
        A copy is made automatically every day and the last {data.retention} are kept. Copy backups to a USB drive or another PC as well, so a dead disk cannot take both the data and its backup.
      </div>

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
        <thead><tr style={{ background: 'var(--color-gray-50)', textAlign: 'left', fontSize: 11 }}>
          <th style={{ padding: 8 }}>When</th><th>Type</th><th>Size</th><th />
        </tr></thead>
        <tbody>
          {data.backups.map(b => (
            <tr key={b.name} style={{ borderTop: '1px solid var(--color-gray-100)' }}>
              <td style={{ padding: 8 }}>{formatDateTime(b.created_at)}</td>
              <td>{KIND[b.kind]}</td><td>{mb(b.size_bytes)}</td>
              <td style={{ textAlign: 'right', paddingRight: 8 }}><Button variant="ghost" onClick={() => download(b.name)}>Download</Button></td>
            </tr>
          ))}
          {data.backups.length === 0 && <tr><td colSpan={4} style={{ padding: 20, textAlign: 'center', color: 'var(--color-gray-400)' }}>No backups yet</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
