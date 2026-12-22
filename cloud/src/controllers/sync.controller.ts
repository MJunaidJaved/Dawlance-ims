import type { Request, Response } from 'express';
import type { PushService, BatchRow } from '../services/push.service.js';
import type { PullService } from '../services/pull.service.js';

export class SyncController {
  constructor(
    private readonly pushService: PushService,
    private readonly pullService: PullService,
  ) {}

  push = async (req: Request, res: Response): Promise<void> => {
    const { batch } = req.body as { batch: BatchRow[] };
    const result = await this.pushService.applyBatch(batch, req.deviceId!);
    res.status(200).json({ data: result });
  };

  pull = async (req: Request, res: Response): Promise<void> => {
    const cursor = (req.query['cursor'] as string) ?? '0';
    const result = await this.pullService.pull(cursor, req.deviceId!);
    res.status(200).json({ data: result });
  };
}
