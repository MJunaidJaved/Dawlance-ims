import type { RoleRepository } from '../repositories/role.repository.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import { isKnownPermission } from '../auth/permissions.js';
import { ValidationError, NotFoundError } from '../utils/AppError.js';

export class RoleService {
  constructor(
    private readonly repo: RoleRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(name: string, permissions: string[]): { id: string } {
    this.validatePermissions(permissions);
    const now = this.clock.nowIso();
    const id = this.ids.next();
    this.repo.insert({
      id,
      name,
      permissions: JSON.stringify(permissions),
      is_system: 0,
      created_at: now,
      updated_at: now,
    });
    return { id };
  }

  update(id: string, name: string, permissions: string[]): void {
    const existing = this.repo.findById(id);
    if (!existing) throw new NotFoundError('Role', id);
    if (existing.is_system) {
      throw new ValidationError('SYSTEM_ROLE', 'Cannot modify a system role');
    }
    this.validatePermissions(permissions);
    this.repo.update({
      ...existing,
      name,
      permissions: JSON.stringify(permissions),
      updated_at: this.clock.nowIso(),
    });
  }

  findAll() {
    return this.repo.findAll();
  }

  findById(id: string) {
    const role = this.repo.findById(id);
    if (!role) throw new NotFoundError('Role', id);
    return role;
  }

  private validatePermissions(permissions: string[]): void {
    for (const p of permissions) {
      if (!isKnownPermission(p)) {
        throw new ValidationError(
          'UNKNOWN_PERMISSION',
          `Unknown permission: ${p}`,
          { permission: p },
        );
      }
    }
  }
}
