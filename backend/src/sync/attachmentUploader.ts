import type { Db } from '../db/connection.js';
import type { Logger } from '../utils/logger.js';

interface PendingAttachment {
  id: string;
  local_path: string;
  owner_type: string;
  owner_id: string;
}

export class AttachmentUploader {
  constructor(
    private readonly db: Db,
    private readonly cloudUrl: string,
    private readonly deviceToken: string,
    private readonly logger: Logger,
  ) {}

  async uploadPending(): Promise<number> {
    const rows = this.db.prepare(
      `SELECT id, local_path, owner_type, owner_id FROM attachments
       WHERE cloud_url IS NULL AND local_path IS NOT NULL
       LIMIT 10`,
    ).all() as PendingAttachment[];

    let uploaded = 0;
    for (const row of rows) {
      try {
        const res = await fetch(`${this.cloudUrl}/upload`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Token': this.deviceToken,
          },
          body: JSON.stringify({
            attachmentId: row.id,
            ownerType: row.owner_type,
            ownerId: row.owner_id,
            localPath: row.local_path,
          }),
        });

        if (res.ok) {
          const body = (await res.json()) as { data: { cloudUrl: string } };
          this.db.prepare('UPDATE attachments SET cloud_url = ? WHERE id = ?')
            .run(body.data.cloudUrl, row.id);
          uploaded++;
        }
      } catch (err) {
        this.logger.warn(`Attachment upload failed for ${row.id}: ${(err as Error).message}`);
      }
    }
    return uploaded;
  }
}
