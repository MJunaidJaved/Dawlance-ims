import type { PgPool } from '../db/pool.js';
import { isAppendOnly } from '@dawlance/shared';

export interface SyncLogRow {
  server_seq: string;
  table_name: string;
  record_id: string;
  device_id: string;
  operation: string;
  received_at: string;
}

export class SyncRepository {
  constructor(private readonly pool: PgPool) {}

  async upsertRow(
    tableName: string,
    payload: Record<string, unknown>,
    deviceId: string,
    receivedAt: string,
  ): Promise<{ applied: boolean }> {
    const cols = Object.keys(payload);
    const vals = Object.values(payload);

    if (cols.length === 0) return { applied: false };

    // Set server_received_at
    if (!cols.includes('server_received_at')) {
      cols.push('server_received_at');
      vals.push(receivedAt);
    } else {
      const idx = cols.indexOf('server_received_at');
      vals[idx] = receivedAt;
    }

    const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
    const colNames = cols.map(c => `"${c}"`).join(', ');

    const client = await this.pool.connect();
    try {
      if (isAppendOnly(tableName)) {
        const result = await client.query(
          `INSERT INTO "${tableName}" (${colNames}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
          vals,
        );
        const applied = (result.rowCount ?? 0) > 0;

        if (applied) {
          await client.query(
            `INSERT INTO sync_log (table_name, record_id, device_id, operation, received_at)
             VALUES ($1, $2, $3, 'insert', $4)`,
            [tableName, payload['id'] as string, deviceId, receivedAt],
          );
        }

        return { applied };
      } else {
        const updateCols = cols.filter(c => c !== 'id').map((c, _i) => {
          const paramIdx = cols.indexOf(c) + 1;
          return `"${c}" = $${paramIdx}`;
        }).join(', ');

        const result = await client.query(
          `INSERT INTO "${tableName}" (${colNames}) VALUES (${placeholders})
           ON CONFLICT (id) DO UPDATE SET ${updateCols}`,
          vals,
        );
        const applied = (result.rowCount ?? 0) > 0;

        if (applied) {
          await client.query(
            `INSERT INTO sync_log (table_name, record_id, device_id, operation, received_at)
             VALUES ($1, $2, $3, 'update', $4)`,
            [tableName, payload['id'] as string, deviceId, receivedAt],
          );
        }

        return { applied };
      }
    } finally {
      client.release();
    }
  }

  async getChangesSince(cursor: string, excludeDeviceId: string, limit = 100): Promise<{ rows: SyncLogRow[]; data: Record<string, Record<string, unknown>> }> {
    const { rows: logRows } = await this.pool.query(
      `SELECT * FROM sync_log WHERE server_seq > $1 AND device_id != $2 ORDER BY server_seq LIMIT $3`,
      [cursor, excludeDeviceId, limit],
    );

    const data: Record<string, Record<string, unknown>> = {};
    for (const log of logRows as SyncLogRow[]) {
      const { rows: dataRows } = await this.pool.query(
        `SELECT * FROM "${log.table_name}" WHERE id = $1`,
        [log.record_id],
      );
      if (dataRows[0]) {
        data[`${log.table_name}:${log.record_id}`] = dataRows[0] as Record<string, unknown>;
      }
    }

    return { rows: logRows as SyncLogRow[], data };
  }
}
