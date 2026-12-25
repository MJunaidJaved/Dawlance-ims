import { useState } from 'react';
import { Input } from '@/components/base/Input.js';
import { Button } from '@/components/base/Button.js';
import { Badge } from '@/components/base/Badge.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDateTime } from '@/utils/format.js';

interface SetupStatus { connected: boolean; siteUrl: string | null; connectedAt: string | null; canConnect: boolean }
interface Result {
  inSync: boolean; joined: boolean; waitingToSend: number; parked: number; checkedAt: string;
  tables: Array<{ table: string; local: number; cloud: number; match: boolean }>;
}

const box = { padding: 12, fontSize: 12, maxWidth: 760 } as const;

/** Desktop only: makes this PC and the website hold exactly the same records. Needs the admin's password. */
export function WebsiteSyncPanel() {
  const api = useApi();
  const { addToast } = useToast();
  const { data: setup, refetch } = useQuery<SetupStatus>('/api/sync-setup/status');
  const [password, setPassword] = useState('');
  const [siteUrl, setSiteUrl] = useState('https://dawlance-ims.vercel.app');
  const [email, setEmail] = useState('');
  const [websitePassword, setWebsitePassword] = useState('');
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  if (!setup) return <div style={box}>Website sync is only available in the desktop app.</div>;
  const needsLogin = !setup.connected;
  const ready = password && (!needsLogin || (siteUrl && email && websitePassword && (setup.canConnect || replace)));

  async function run() {
    setBusy(true);
    try {
      const out = await api.post<Result>('/api/sync/full', {
        password,
        ...(needsLogin ? { siteUrl, email, websitePassword, replaceExisting: replace } : {}),
      });
      setResult(out);
      setPassword(''); setWebsitePassword('');
      refetch();
      addToast(out.inSync ? 'success' : 'warning', out.inSync ? 'This PC and the website are identical.' : 'Synced, but some tables still differ. See the list.');
    } catch { /* the api layer showed the reason */ } finally { setBusy(false); }
  }

  const bad = result?.tables.filter(t => !t.match) ?? [];
  return (
    <div style={box}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Sync 100% with the website</div>
      <div style={{ marginBottom: 10, color: 'var(--color-gray-600)' }}>
        {setup.connected
          ? <>Connected to <b>{setup.siteUrl}</b>{setup.connectedAt ? ` since ${formatDateTime(setup.connectedAt)}` : ''}. This sends everything on this PC, downloads everything on the website, then compares every table.</>
          : <>This PC is not connected to the website yet. Sign in with the website account to connect it and copy everything onto this PC.</>}
      </div>

      {needsLogin && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 8 }}>
          <Input label="Website address" value={siteUrl} onChange={e => setSiteUrl(e.target.value)} />
          <Input label="Website email" value={email} onChange={e => setEmail(e.target.value)} />
          <Input label="Website password" type="password" value={websitePassword} onChange={e => setWebsitePassword(e.target.value)} />
        </div>
      )}
      {needsLogin && !setup.canConnect && (
        <label style={{ display: 'block', marginBottom: 8, color: 'var(--color-error)' }}>
          <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />{' '}
          This PC already has its own records. Replace them with the website’s copy (a backup is saved first).
        </label>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', marginBottom: 12 }}>
        <div style={{ width: 240 }}>
          <Input label="Admin password (required)" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" />
        </div>
        <Button size="toolbar" disabled={busy || !ready} onClick={run}>{busy ? 'Syncing… please wait' : 'Sync now'}</Button>
      </div>

      {result && (
        <div>
          <div style={{ marginBottom: 6 }}>
            <Badge variant={result.inSync ? 'success' : 'warning'}>{result.inSync ? 'Identical to the website' : `${bad.length} table(s) differ`}</Badge>
            {' '}checked {formatDateTime(result.checkedAt)}
            {result.waitingToSend > 0 ? ` · ${result.waitingToSend} change(s) still waiting to be sent` : ''}
            {result.parked > 0 ? ` · ${result.parked} waiting for related records` : ''}
          </div>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr style={{ textAlign: 'left', color: 'var(--color-gray-500)' }}><th>Table</th><th>This PC</th><th>Website</th><th /></tr></thead>
            <tbody>
              {result.tables.map(t => (
                <tr key={t.table} style={{ borderTop: '1px solid var(--color-gray-100)' }}>
                  <td>{t.table}</td><td>{t.local}</td><td>{t.cloud}</td>
                  <td><Badge variant={t.match ? 'success' : 'error'}>{t.match ? 'same' : 'differs'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
