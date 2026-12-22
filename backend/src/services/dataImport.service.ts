import type { DataImportRepository } from '../repositories/dataImport.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateImportBatchInput {
  readonly importType: 'products' | 'opening_stock' | 'customers' | 'guarantors' | 'running_installments' | 'credit_balances' | 'suppliers';
  readonly fileName: string;
  readonly totalRows: number;
}

export class DataImportService {
  constructor(
    private readonly importRepo: DataImportRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  createBatch(input: CreateImportBatchInput, actor: Actor): { id: string } {
    const batchId = this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.importRepo.insert({
        id: batchId,
        import_type: input.importType,
        file_name: input.fileName,
        total_rows: input.totalRows,
        imported_rows: 0,
        error_rows: 0,
        errors: null,
        status: 'validated',
        imported_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      this.audit.write({
        tableName: 'import_batches',
        recordId: batchId,
        action: 'insert',
        newValues: { import_type: input.importType, file_name: input.fileName, total_rows: input.totalRows },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: batchId };
  }

  findById(id: string) {
    const row = this.importRepo.findById(id);
    if (!row) throw new NotFoundError('ImportBatch', id);
    return row;
  }
}
