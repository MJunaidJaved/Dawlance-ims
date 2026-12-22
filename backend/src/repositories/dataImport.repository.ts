import { BaseRepository } from './base.repository.js';
import type { ImportBatchRow } from '../models/dataImport.model.js';
import type { Db } from '../db/connection.js';

export class DataImportRepository extends BaseRepository<ImportBatchRow> {
  protected readonly table = 'import_batches';

  constructor(db: Db) {
    super(db);
  }

  insert(row: ImportBatchRow): void {
    this.stmt(
      `INSERT INTO import_batches (id, import_type, file_name, total_rows, imported_rows,
       error_rows, errors, status, imported_by, device_id, created_at, server_received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.import_type, row.file_name, row.total_rows, row.imported_rows,
      row.error_rows, row.errors, row.status, row.imported_by, row.device_id,
      row.created_at, row.server_received_at,
    );
  }

  updateStatus(id: string, status: ImportBatchRow['status'], importedRows: number, errorRows: number, errors: string | null): void {
    this.stmt(
      'UPDATE import_batches SET status = ?, imported_rows = ?, error_rows = ?, errors = ? WHERE id = ?',
    ).run(status, importedRows, errorRows, errors, id);
  }
}
