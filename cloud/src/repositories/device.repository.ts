import type { PgPool } from '../db/pool.js';

export interface DeviceCredentialRow {
  device_id: string;
  token_hash: string;
  created_at: string;
  revoked_at: string | null;
}

export class DeviceRepository {
  constructor(private readonly pool: PgPool) {}

  async findCredential(deviceId: string): Promise<DeviceCredentialRow | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM device_credentials WHERE device_id = $1',
      [deviceId],
    );
    return (rows[0] as DeviceCredentialRow | undefined) ?? null;
  }

  async insertCredential(deviceId: string, tokenHash: string, createdAt: string): Promise<void> {
    await this.pool.query(
      `INSERT INTO device_credentials (device_id, token_hash, created_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (device_id) DO UPDATE SET token_hash = $2, created_at = $3, revoked_at = NULL`,
      [deviceId, tokenHash, createdAt],
    );
  }

  async revokeDevice(deviceId: string, revokedAt: string): Promise<void> {
    await this.pool.query(
      'UPDATE device_credentials SET revoked_at = $2 WHERE device_id = $1',
      [deviceId, revokedAt],
    );
  }

  async isRevoked(deviceId: string): Promise<boolean> {
    const { rows } = await this.pool.query(
      'SELECT revoked_at FROM device_credentials WHERE device_id = $1',
      [deviceId],
    );
    const row = rows[0] as { revoked_at: string | null } | undefined;
    return row?.revoked_at != null;
  }

  async getDeviceStatus(deviceId: string): Promise<string | null> {
    const { rows } = await this.pool.query(
      'SELECT status FROM devices WHERE id = $1',
      [deviceId],
    );
    const row = rows[0] as { status: string } | undefined;
    return row?.status ?? null;
  }
}
