import type { DbDriver } from '../db/driver.js';
import type { UserRow } from '../models/user.model.js';
import type { RoleRow } from '../models/role.model.js';
import type { DeviceRow } from '../models/device.model.js';

/**
 * Read-only, dual-driver lookups for AuthService only. Deliberately
 * separate from the existing `UserRepository` / `RoleRepository` /
 * `DeviceRepository` (which stay SQLite-only): those three are also used
 * by `UserService` / `RoleService` / `DeviceService` (admin CRUD, not part
 * of this pilot), so converting them would have forced those untouched
 * services to change too. Phase 2 retires this file once everything
 * shares one async repository per table.
 */
export class AuthUserRepository {
  constructor(private readonly driver: DbDriver) {}

  findByUsername(username: string): Promise<UserRow | undefined> {
    return this.driver.get<UserRow>(
      'SELECT * FROM users WHERE username = ? AND deleted_at IS NULL',
      [username],
    );
  }
}

export class AuthRoleRepository {
  constructor(private readonly driver: DbDriver) {}

  findById(id: string): Promise<RoleRow | undefined> {
    return this.driver.get<RoleRow>('SELECT * FROM roles WHERE id = ?', [id]);
  }
}

export class AuthDeviceRepository {
  /** `preferredDeviceId`: on a PC connected to the website, sign-ins belong to that PC's own device, not just the first one. */
  constructor(private readonly driver: DbDriver, private readonly preferredDeviceId?: () => string | undefined) {}

  findById(id: string): Promise<DeviceRow | undefined> {
    return this.driver.get<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id]);
  }

  async findFirst(): Promise<DeviceRow | undefined> {
    const own = this.preferredDeviceId?.();
    if (own) {
      const row = await this.driver.get<DeviceRow>('SELECT * FROM devices WHERE id = ? AND status = ?', [own, 'active']);
      if (row) return row;
    }
    return this.driver.get<DeviceRow>('SELECT * FROM devices WHERE status = ? LIMIT 1', ['active']);
  }
}
