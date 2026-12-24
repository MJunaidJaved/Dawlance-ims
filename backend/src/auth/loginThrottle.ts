import type { LoginAttemptRepository } from '../repositories/loginAttempt.repository.js';
import type { Clock } from '../utils/dates.js';

/** Failed sign-ins allowed per key within the window before further attempts are refused. */
export const MAX_FAILED_LOGINS = 10;
/** Length of the counting window, in minutes. */
export const LOGIN_WINDOW_MINUTES = 15;

/** Blocks password guessing on the web login. Keyed by client IP + email so one user cannot lock out everyone. */
export class LoginThrottle {
  constructor(
    private readonly repo: LoginAttemptRepository,
    private readonly clock: Clock,
  ) {}

  static keyFor(ip: string, email: string): string {
    return `${ip}|${email.trim().toLowerCase()}`.slice(0, 200);
  }

  private cutoff(): string {
    return new Date(this.clock.nowMs() - LOGIN_WINDOW_MINUTES * 60_000).toISOString();
  }

  async isBlocked(key: string): Promise<boolean> {
    return (await this.repo.failuresSince(key, this.cutoff())) >= MAX_FAILED_LOGINS;
  }

  async recordFailure(key: string): Promise<void> {
    const cutoff = this.cutoff();
    await this.repo.addFailure(key, this.clock.nowIso(), cutoff);
    await this.repo.purgeBefore(cutoff);
  }

  async recordSuccess(key: string): Promise<void> {
    await this.repo.clear(key);
  }
}
