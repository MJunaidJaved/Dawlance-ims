import type { SettingRow, ScopeType } from '../models/setting.model.js';
import type { SettingRepository } from '../repositories/setting.repository.js';

export interface ResolutionScope {
  readonly branchId?: string | undefined;
  readonly categoryId?: string | undefined;
  readonly productId?: string | undefined;
}

const SCOPE_PRIORITY: readonly ScopeType[] = [
  'product',
  'category',
  'branch',
  'company',
];

export class SettingsResolver {
  constructor(private readonly repo: SettingRepository) {}

  resolve(key: string, scope: ResolutionScope): string | undefined {
    const rows = this.repo.findByKey(key);
    if (rows.length === 0) return undefined;

    const byScope = new Map<string, SettingRow>();
    for (const row of rows) {
      const tag = row.scope_id === null
        ? row.scope_type
        : `${row.scope_type}:${row.scope_id}`;
      byScope.set(tag, row);
    }

    for (const scopeType of SCOPE_PRIORITY) {
      const id = scopeIdFor(scopeType, scope);
      if (id === undefined) continue;
      const tag = id === null ? scopeType : `${scopeType}:${id}`;
      const match = byScope.get(tag);
      if (match !== undefined) return match.value;
    }

    return undefined;
  }
}

function scopeIdFor(
  scopeType: ScopeType,
  scope: ResolutionScope,
): string | null | undefined {
  switch (scopeType) {
    case 'product':
      return scope.productId !== undefined ? scope.productId : undefined;
    case 'category':
      return scope.categoryId !== undefined ? scope.categoryId : undefined;
    case 'branch':
      return scope.branchId !== undefined ? scope.branchId : undefined;
    case 'company':
      return null;
  }
}
