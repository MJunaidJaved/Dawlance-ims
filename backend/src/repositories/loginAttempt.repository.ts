import type { DbDriver } from '../db/driver.js';

/** Failed-login counters. SQL only; the policy (limits, window) lives in `LoginThrottle`. */
export class LoginAttemptRepository {
  constructor(private readonly driver: DbDriver) {}

  /** Failed attempts for `key` inside the window that started at or after `windowCutoff`. */
  async failuresSince(key: string, windowCutoff: string): Promise<number> {
    const row = await this.driver.get<{ attempts: number | string }>(
      'SELECT attempts FROM login_attempts WHERE key = ? AND window_start >= ?',
      [key, windowCutoff],
    );
    return row ? Number(row.attempts) : 0;
  }

  /** Atomically add one failure; starts a fresh window if the old one has expired. */
  async addFailure(key: string, now: string, windowCutoff: string): Promise<void> {
    await this.driver.run(
      `INSERT INTO login_attempts (key, window_start, attempts) VALUES (?, ?, 1)
       ON CONFLICT (key) DO UPDATE SET
         attempts = CASE WHEN login_attempts.window_start < ? THEN 1 ELSE login_attempts.attempts + 1 END,
         window_start = CASE WHEN login_attempts.window_start < ? THEN ? ELSE login_attempts.window_start END`,
      [key, now, windowCutoff, windowCutoff, now],
    );
  }

  /** Drop counters whose window has ended, so the table cannot grow without bound. */
  async purgeBefore(windowCutoff: string): Promise<void> {
    await this.driver.run('DELETE FROM login_attempts WHERE window_start < ?', [windowCutoff]);
  }

  async clear(key: string): Promise<void> {
    await this.driver.run('DELETE FROM login_attempts WHERE key = ?', [key]);
  }
}
