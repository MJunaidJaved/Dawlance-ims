import type { AttachmentRepository } from '../repositories/attachment.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateAttachmentInput {
  readonly ownerType: 'customer' | 'guarantor' | 'sale' | 'payment' | 'repossession' | 'purchase';
  readonly ownerId: string;
  readonly docType: string;
  readonly fileName: string;
  readonly localPath?: string;
  readonly sha256?: string;
}

export class AttachmentService {
  constructor(
    private readonly attachRepo: AttachmentRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateAttachmentInput, actor: Actor): { id: string } {
    const attachId = this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.attachRepo.insert({
        id: attachId,
        owner_type: input.ownerType,
        owner_id: input.ownerId,
        doc_type: input.docType,
        file_name: input.fileName,
        local_path: input.localPath ?? null,
        cloud_url: null,
        sha256: input.sha256 ?? null,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'attachments',
        recordId: attachId,
        action: 'insert',
        newValues: { owner_type: input.ownerType, owner_id: input.ownerId, doc_type: input.docType },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: attachId };
  }

  findByOwner(ownerType: string, ownerId: string) {
    return this.attachRepo.findByOwner(ownerType, ownerId);
  }

  findById(id: string) {
    const row = this.attachRepo.findById(id);
    if (!row) throw new NotFoundError('Attachment', id);
    return row;
  }
}
