import { useState } from 'react';
import { Input } from '@/components/base/Input.js';
import { Button } from '@/components/base/Button.js';
import { Badge } from '@/components/base/Badge.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useAuth } from '@/hooks/useAuth.js';
import { useToast } from '@/hooks/useToast.js';
import { formatDateTime } from '@/utils/format.js';

interface SetupStatus { connected: boolean; siteUrl: string | null; connectedAt: string | null; canConnect: boolean }
interface Verify {
  inSync: boolean; waitingToSend: number; parked: number; checkedAt: string;
  tables: Array<{ table: string; local: number; cloud: number; match: boolean }>;
}
interface Connected { deviceCode: string; rows: number; verify: Verify }

const box = { background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: 12, marginBottom: 12, fontSize: 12 } as const;

/** Joins this PC to the website (new installs) and proves, table by table, that both hold the same records. */
export function WebsiteLinkPanel() {
  const api = useApi();
  const { logout } = useAuth();
  const { addToast } = useToast();
  const { data: setup, refetch } = useQuery<SetupStatus>('/api/sync-setup/status', 10_000);
  const [siteUrl, setSiteUrl] = useState('https://dawlance-ims.vercel.app');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [verify, setVerify] = useState<Verify | null>(null);

  if (!setup) return null; // the website build has no such endpoint

  async function connect() {
    setBusy(true);
    try {
      const out = await api.post<Connected>('/api/sync-setup/connect', { siteUrl, email, password });
      addToast('success', `Connected as ${out.deviceCode}. ${out.verify.inSync ? 'Everything matches the website.' : 'Some tables differ; see the check below.'} Please sign in again with your website users.`);
      setVerify(out.verify);
      setPassword('');
      // this PC's own users were replaced by the website's, so the old session is no longer valid
      setTimeout(() => logout(), 3500);
    } catch { /* the api layer showed the reason */ } finally { setBusy(false); }
  }

  async function runVerify() {
    setBusy(true);
    try { setVerify(await api.get<Verify>('/api/sync/verify')); refetch(); }
    catch { /* the api layer showed the reason */ } finally { setBusy(false); }
  }

  const mismatches = verify?.tables.filter(t => !t.match) ?? [];
  return (
    <div style={box}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Website link</div>
      {setup.connected ? (
        <>
          <div style={{ marginBottom: 8 }}>
            Connected to <b>{setup.siteUrl}</b>{setup.connectedAt ? ` since ${formatDateTime(setup.connectedAt)}` : ''}. Changes travel both ways automatically.
          </div>
          <Button size="toolbar" variant="secondary" disabled={busy} onClick={runVerify}>{busy ? 'Checking…' : 'Check that everything matches the website'}</Button>
        </>
      ) : setup.canConnect ? (
        <>
          <div style={{ marginBottom: 8 }}>
            This is a new installation. Sign in with the website account to copy everything from the website onto this PC. <b>Anything entered on this PC so far will be replaced.</b>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 8 }}>
            <Input label="Website address" value={siteUrl} onChange={e => setSiteUrl(e.target.value)} />
            <Input label="Website email" type="email" value={email} onChange={e => setEmail(e.target.value)} />
            <Input label="Website password" type="password" value={password} onChange={e => setPassword(e.target.value)} />
          </div>
          <Button size="toolbar" disabled={busy || !siteUrl || !email || !password} onClick={connect}>{busy ? 'Copying from the website… please wait' : 'Connect and copy from website'}</Button>
        </>
      ) : (
        <div>This PC already has its own records, so it cannot be replaced by the website’s copy.</div>
      )}

      {verify && (
        <div style={{ marginTop: 10 }}>
          <div style={{ marginBottom: 6 }}>
            <Badge variant={verify.inSync ? 'success' : 'warning'}>{verify.inSync ? 'Identical to the website' : `${mismatches.length} table(s) differ`}</Badge>
            {' '}checked {formatDateTime(verify.checkedAt)}
            {verify.waitingToSend > 0 ? ` · ${verify.waitingToSend} change(s) still waiting to be sent` : ''}
            {verify.parked > 0 ? ` · ${verify.parked} waiting for related records` : ''}
          </div>
          {!verify.inSync && (
            <div style={{ color: 'var(--color-gray-600)' }}>
              A difference is normal while changes are still travelling; run the check again in a minute.
              {mismatches.map(t => <div key={t.table}>{t.table}: this PC {t.local} · website {t.cloud}</div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
