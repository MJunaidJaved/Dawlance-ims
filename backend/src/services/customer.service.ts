import type { CustomerRepository } from '../repositories/customer.repository.js';
import type { DocSequenceRepository } from '../repositories/docSequence.repository.js';
import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError, ConflictError } from '../utils/AppError.js';

interface CreateCustomerInput {
  readonly id?: string | undefined;
  readonly fullName: string;
  readonly fatherOrHusband?: string | undefined;
  readonly cnic?: string | undefined;
  readonly phone: string;
  readonly phoneAlt?: string | undefined;
  readonly address?: string | undefined;
  readonly workAddress?: string | undefined;
  readonly occupation?: string | undefined;
  readonly monthlyIncome?: number | undefined;
  readonly creditLimit?: number | undefined;
  readonly notes?: string | undefined;
}

export class CustomerService {
  constructor(
    private readonly customerRepo: CustomerRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateCustomerInput, actor: Actor): { id: string; customerCode: string } {
    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);

    const customerId = input.id ?? this.ids.next();

    const existing = this.customerRepo.findById(customerId);
    if (existing) {
      return { id: existing.id, customerCode: existing.customer_code };
    }

    const byPhone = this.customerRepo.findByPhone(input.phone);
    if (byPhone) {
      throw new ConflictError('DUPLICATE_PHONE', `A customer with phone ${input.phone} already exists`);
    }

    const now = this.clock.nowIso();

    const result = this.uow.run(() => {
      const br = this.branchRepo.findById(actor.branchId);
      if (!br) throw new NotFoundError('Branch', actor.branchId);

      const customerCode = this.docSeq.next(actor.deviceId, 'sale', br.code, device.code)
        .replace(/S(\d+)$/, 'C$1');

      this.customerRepo.insert({
        id: customerId,
        customer_code: customerCode,
        full_name: input.fullName,
        father_or_husband: input.fatherOrHusband ?? null,
        cnic: input.cnic ?? null,
        phone: input.phone,
        phone_alt: input.phoneAlt ?? null,
        address: input.address ?? null,
        work_address: input.workAddress ?? null,
        occupation: input.occupation ?? null,
        monthly_income: input.monthlyIncome ?? null,
        credit_limit: input.creditLimit ?? null,
        status: 'active',
        notes: input.notes ?? null,
        home_branch_id: actor.branchId,
        import_batch_id: null,
        created_by: actor.userId,
        updated_by: null,
        device_id: actor.deviceId,
        created_at: now,
        updated_at: now,
        server_received_at: null,
        deleted_at: null,
      });

      this.audit.write({
        tableName: 'customers',
        recordId: customerId,
        action: 'insert',
        newValues: { full_name: input.fullName, phone: input.phone },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: customerId, customerCode };
    });

    return result;
  }

  findById(id: string) {
    const row = this.customerRepo.findById(id);
    if (!row) throw new NotFoundError('Customer', id);
    return row;
  }

  search(q: string, limit = 20) {
    const trimmed = q.trim();
    if (trimmed.length === 0) return this.customerRepo.listRecent(limit);
    return this.customerRepo.search(trimmed, limit);
  }
}
