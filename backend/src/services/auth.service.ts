import type { Actor } from '../types/express.js';
import type { AuthUserRepository, AuthRoleRepository, AuthDeviceRepository } from '../repositories/authLookup.repository.js';
import type { PasswordHasher } from '../utils/password.js';
import type { Clock } from '../utils/dates.js';
import type { Permission } from '../auth/permissions.js';
import { isKnownPermission } from '../auth/permissions.js';
import { signToken, verifyToken } from '../utils/jwt.js';
import { AuthError } from '../utils/AppError.js';

interface SessionPayload {
  readonly actor: Actor;
  readonly exp: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export class AuthService {
  constructor(
    private readonly userRepo: AuthUserRepository,
    private readonly roleRepo: AuthRoleRepository,
    private readonly deviceRepo: AuthDeviceRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly jwtSecret: string,
  ) {}

  async login(username: string, password: string, deviceId?: string): Promise<{ token: string; actor: Actor; user: { id: string; username: string; full_name: string; role_id: string; role: string; permissions: string[]; all_branches: boolean } }> {
    const user = await this.userRepo.findByUsername(username);
    if (!user || !user.is_active) {
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid username or password');
    }

    if (!this.passwordHasher.verify(password, user.password_hash)) {
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid username or password');
    }

    // If no deviceId provided, auto-select the first active device (single-terminal setup)
    const device = deviceId
      ? await this.deviceRepo.findById(deviceId)
      : await this.deviceRepo.findFirst();
    if (!device) {
      throw new AuthError('DEVICE_NOT_FOUND', 'Device not registered');
    }
    if (device.status === 'revoked') {
      throw new AuthError('DEVICE_REVOKED', 'Device has been revoked');
    }

    const role = await this.roleRepo.findById(user.role_id);
    if (!role) {
      throw new AuthError('ROLE_NOT_FOUND', 'User role not found');
    }

    const rawPerms: unknown = JSON.parse(role.permissions);
    const permissions: Permission[] = [];
    if (Array.isArray(rawPerms)) {
      for (const p of rawPerms) {
        if (typeof p === 'string' && isKnownPermission(p)) {
          permissions.push(p);
        }
      }
    }

    const isOwner = role.name === 'Owner';

    const actor: Actor = {
      userId: user.id,
      deviceId: device.id,
      branchId: device.branch_id,
      roleId: role.id,
      permissions,
      isOwner,
    };

    const token = signToken(
      { actor, exp: this.clock.nowMs() + SESSION_TTL_MS } satisfies SessionPayload,
      this.jwtSecret,
    );

    return {
      token,
      actor,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role_id: role.id,
        role: role.name,
        permissions,
        all_branches: isOwner,
      },
    };
  }

  validateSession(token: string): Actor | undefined {
    const payload = verifyToken<SessionPayload>(token, this.jwtSecret);
    if (!payload) return undefined;
    if (this.clock.nowMs() > payload.exp) return undefined;
    return payload.actor;
  }

  // Stateless JWTs can't be revoked server-side without a blocklist table
  // (not part of this pilot) — the client just discards the token.
  logout(_token: string): void {
    // intentionally a no-op
  }
}
