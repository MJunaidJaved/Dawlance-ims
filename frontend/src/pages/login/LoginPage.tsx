import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Input } from '@/components/base/Input.js';
import { useAuth } from '@/hooks/useAuth.js';
import { getApiBase, ROUTES } from '@/utils/constants.js';
import type { User } from '@/types/index.js';
import styles from './LoginPage.module.css';

export function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch(`${getApiBase()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      const json = await res.json() as {
        data?: { user: User; token: string; actor: { deviceId: string; branchId: string } };
        error?: { message: string };
      };

      if (!res.ok) {
        setError(json.error?.message ?? 'Login failed');
        return;
      }

      if (json.data) {
        login(json.data.user, json.data.token, json.data.actor.deviceId, json.data.actor.branchId);
        navigate(ROUTES.SALES_POS);
      }
    } catch {
      setError('Cannot connect to server');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.header}>
          <div className={styles.logo}>DAWLANCE IMS</div>
          <div className={styles.subtitle}>Franchise Management System</div>
        </div>
        <div className={styles.body}>
          <div className={styles.title}>Sign In</div>
          <form className={styles.fields} onSubmit={handleSubmit}>
            <Input label="Username" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required />
            <Input label="Password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required />
            {error && <div className={styles.error}>{error}</div>}
            <button type="submit" className={styles.submitBtn} disabled={loading}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        </div>
        <div className={styles.footer}>
          Default: <strong>admin</strong> / <strong>admin123</strong>
        </div>
      </div>
    </div>
  );
}
