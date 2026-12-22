import type { SettingRepository } from '../repositories/setting.repository.js';
import type { SettingsResolver, ResolutionScope } from './settings.resolver.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { ScopeType } from '../models/setting.model.js';

export class SettingService {
  constructor(
    private readonly repo: SettingRepository,
    private readonly resolver: SettingsResolver,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  resolve(key: string, scope: ResolutionScope): string | undefined {
    return this.resolver.resolve(key, scope);
  }

  set(
    scopeType: ScopeType,
    scopeId: string | null,
    key: string,
    value: string,
    updatedBy: string,
  ): void {
    const now = this.clock.nowIso();
    this.repo.upsert({
      id: this.ids.next(),
      scope_type: scopeType,
      scope_id: scopeId,
      key,
      value,
      updated_by: updatedBy,
      created_at: now,
      updated_at: now,
    });
  }

  listByScope(scopeType: ScopeType, scopeId: string | null) {
    return this.repo.findByScope(scopeType, scopeId);
  }
}
