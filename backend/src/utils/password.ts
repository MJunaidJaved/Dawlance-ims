import { pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';

const SALT_BYTES = 16;
const ITERATIONS = 100_000;
const KEY_LENGTH = 32;
const DIGEST = 'sha256';

export interface PasswordHasher {
  hash(plain: string): string;
  verify(plain: string, stored: string): boolean;
}

export class Pbkdf2Hasher implements PasswordHasher {
  hash(plain: string): string {
    const salt = randomBytes(SALT_BYTES);
    const derived = pbkdf2Sync(plain, salt, ITERATIONS, KEY_LENGTH, DIGEST);
    return `pbkdf2:${ITERATIONS}:${salt.toString('hex')}:${derived.toString('hex')}`;
  }

  verify(plain: string, stored: string): boolean {
    const parts = stored.split(':');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
    const iterations = Number(parts[1]);
    if (!Number.isFinite(iterations) || iterations <= 0) return false;
    const salt = Buffer.from(parts[2]!, 'hex');
    const expected = Buffer.from(parts[3]!, 'hex');
    const derived = pbkdf2Sync(plain, salt, iterations, KEY_LENGTH, DIGEST);
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  }
}
