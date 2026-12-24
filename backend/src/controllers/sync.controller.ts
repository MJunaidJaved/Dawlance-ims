import type { Request, Response } from 'express';
import type { SyncService } from '../services/sync.service.js';

export class SyncController {
  constructor(private readonly service: SyncService) {}

  status = (_req: Request, res: Response): void => { res.json({ data: this.service.status() }); };
  conflicts = (_req: Request, res: Response): void => { res.json({ data: this.service.conflicts() }); };
  force = async (_req: Request, res: Response): Promise<void> => { res.json({ data: await this.service.forceSync() }); };
}
