import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import { NotFoundError } from '../utils/AppError.js';

export class DeviceService {
  constructor(
    private readonly repo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  register(branchId: string, code: string, name: string, registeredBy: string): { id: string } {
    const branch = this.branchRepo.findById(branchId);
    if (!branch) throw new NotFoundError('Branch', branchId);

    const now = this.clock.nowIso();
    const id = this.ids.next();
    this.repo.insert({
      id,
      branch_id: branchId,
      code,
      name,
      status: 'active',
      max_offline_hours: 72,
      last_sync_at: null,
      registered_by: registeredBy,
      created_at: now,
      updated_at: now,
    });
    return { id };
  }

  revoke(id: string): void {
    const device = this.repo.findById(id);
    if (!device) throw new NotFoundError('Device', id);
    this.repo.updateStatus(id, 'revoked', this.clock.nowIso());
  }

  findById(id: string) {
    const device = this.repo.findById(id);
    if (!device) throw new NotFoundError('Device', id);
    return device;
  }
}
