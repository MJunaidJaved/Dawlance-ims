import { createHash, randomBytes } from 'node:crypto';
import type { DeviceRepository } from '../repositories/device.repository.js';
import { AuthError } from '../utils/AppError.js';

export class DeviceService {
  constructor(private readonly deviceRepo: DeviceRepository) {}

  async register(deviceId: string): Promise<{ token: string }> {
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.deviceRepo.insertCredential(deviceId, tokenHash, new Date().toISOString());
    return { token };
  }

  async verify(token: string): Promise<{ deviceId: string }> {
    const tokenHash = createHash('sha256').update(token).digest('hex');

    // Find the credential by hash — scan device_credentials
    const { rows } = await this.deviceRepo['pool'].query(
      'SELECT device_id, revoked_at FROM device_credentials WHERE token_hash = $1',
      [tokenHash],
    );

    const row = rows[0] as { device_id: string; revoked_at: string | null } | undefined;
    if (!row) throw new AuthError('Invalid device token');
    if (row.revoked_at) throw new AuthError('Device has been revoked');

    // Also check device status
    const status = await this.deviceRepo.getDeviceStatus(row.device_id);
    if (status === 'revoked') throw new AuthError('Device has been revoked');

    return { deviceId: row.device_id };
  }

  async revoke(deviceId: string): Promise<void> {
    await this.deviceRepo.revokeDevice(deviceId, new Date().toISOString());
  }
}
