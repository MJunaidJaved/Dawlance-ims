import { BaseRepository } from './base.repository.js';
import type { AttachmentRow } from '../models/attachment.model.js';
import type { Db } from '../db/connection.js';

export class AttachmentRepository extends BaseRepository<AttachmentRow> {
  protected readonly table = 'attachments';

  constructor(db: Db) {
    super(db);
  }

  insert(row: AttachmentRow): void {
    this.stmt(
      `INSERT INTO attachments (id, owner_type, owner_id, doc_type, file_name, local_path,
       cloud_url, sha256, created_by, device_id, created_at, server_received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.owner_type, row.owner_id, row.doc_type, row.file_name, row.local_path,
      row.cloud_url, row.sha256, row.created_by, row.device_id,
      row.created_at, row.server_received_at,
    );
  }

  findByOwner(ownerType: string, ownerId: string): AttachmentRow[] {
    return this.stmt(
      'SELECT * FROM attachments WHERE owner_type = ? AND owner_id = ?',
    ).all(ownerType, ownerId) as AttachmentRow[];
  }
}
