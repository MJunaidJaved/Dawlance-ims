import type { GuarantorRepository } from '../repositories/guarantor.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateGuarantorInput {
  readonly id?: string | undefined;
  readonly customerId?: string | undefined;
  readonly fullName: string;
  readonly cnic?: string | undefined;
  readonly phone: string;
  readonly address?: string | undefined;
  readonly occupation?: string | undefined;
}

export class GuarantorService {
  constructor(
    private readonly guarantorRepo: GuarantorRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateGuarantorInput, actor: Actor): { id: string } {
    const gId = input.id ?? this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.guarantorRepo.insert({
        id: gId,
        customer_id: input.customerId ?? null,
        full_name: input.fullName,
        cnic: input.cnic ?? null,
        phone: input.phone,
        address: input.address ?? null,
        occupation: input.occupation ?? null,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        updated_at: now,
        server_received_at: null,
        deleted_at: null,
      });

      this.audit.write({
        tableName: 'guarantors',
        recordId: gId,
        action: 'insert',
        newValues: { full_name: input.fullName },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: gId };
  }

  findById(id: string) {
    const row = this.guarantorRepo.findById(id);
    if (!row) throw new NotFoundError('Guarantor', id);
    return row;
  }
}
