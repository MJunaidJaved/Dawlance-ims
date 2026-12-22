import type { BranchRepository } from '../repositories/branch.repository.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import { NotFoundError } from '../utils/AppError.js';

export class BranchService {
  constructor(
    private readonly repo: BranchRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(code: string, name: string, phone?: string, address?: string): { id: string } {
    const now = this.clock.nowIso();
    const id = this.ids.next();
    this.repo.insert({
      id,
      code,
      name,
      phone: phone ?? null,
      address: address ?? null,
      is_active: 1,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    return { id };
  }

  findAll() {
    return this.repo.findAll();
  }

  findById(id: string) {
    const branch = this.repo.findById(id);
    if (!branch) throw new NotFoundError('Branch', id);
    return branch;
  }
}
