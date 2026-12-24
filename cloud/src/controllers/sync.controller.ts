import type { Request, Response } from 'express';
import type { PushService, BatchRow } from '../services/push.service.js';
import type { PullService } from '../services/pull.service.js';
import { CloudError } from '../utils/AppError.js';

const MAX_PUSH_ROWS = 500;
const DEFAULT_PULL_LIMIT = 200;
const MAX_PULL_LIMIT = 500;

function bad(message: string): CloudError {
  return new CloudError('BAD_REQUEST', message, 400);
}

function parseBatch(body: unknown): BatchRow[] {
  const batch = (body as { batch?: unknown } | undefined)?.batch;
  if (!Array.isArray(batch) || batch.length === 0 || batch.length > MAX_PUSH_ROWS) throw bad(`batch must hold 1 to ${MAX_PUSH_ROWS} rows`);
  const seen = new Set<number>();
  return batch.map((r: unknown) => {
    const row = r as Partial<BatchRow> | null;
    const payload = row?.payload;
    if (!row || !Number.isInteger(row.seq) || typeof row.tableName !== 'string' || typeof row.recordId !== 'string'
      || !payload || typeof payload !== 'object' || Array.isArray(payload) || (payload as { id?: unknown }).id !== row.recordId) {
      throw bad('every row needs seq, tableName, recordId and a payload whose id equals recordId');
    }
    if (seen.has(row.seq!)) throw bad('duplicate seq in batch');
    seen.add(row.seq!);
    return { seq: row.seq!, tableName: row.tableName, recordId: row.recordId, operation: String(row.operation ?? 'update'), payload: payload as Record<string, unknown> };
  });
}

export class SyncController {
  constructor(
    private readonly pushService: PushService,
    private readonly pullService: PullService,
  ) {}

  push = async (req: Request, res: Response): Promise<void> => {
    const result = await this.pushService.applyBatch(parseBatch(req.body), req.deviceId!);
    res.status(200).json({ data: result });
  };

  pull = async (req: Request, res: Response): Promise<void> => {
    const cursor = typeof req.query['cursor'] === 'string' ? req.query['cursor'] : '0';
    if (!/^\d{1,18}$/.test(cursor)) throw bad('cursor must be a number');
    const asked = Number.parseInt(String(req.query['limit'] ?? ''), 10);
    const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_PULL_LIMIT) : DEFAULT_PULL_LIMIT;
    res.status(200).json({ data: await this.pullService.pull(cursor, req.deviceId!, limit) });
  };
}
