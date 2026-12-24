import { createReadStream } from 'node:fs';
import type { Request, Response } from 'express';
import type { BackupService } from '../backup/backup.service.js';
import { ValidationError } from '../utils/AppError.js';

export class BackupController {
  constructor(private readonly service: BackupService) {}

  status = (_req: Request, res: Response): void => {
    res.json({ data: this.service.status() });
  };

  create = (_req: Request, res: Response): void => {
    res.status(201).json({ data: this.service.create('manual') });
  };

  download = (req: Request, res: Response): void => {
    const path = this.service.resolve(req.params['name']!);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params['name']!}"`);
    createReadStream(path).pipe(res);
  };

  restore = (req: Request, res: Response): void => {
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body)) throw new ValidationError('INVALID_BACKUP_FILE', 'Send the backup file as the request body');
    res.status(202).json({ data: this.service.stageRestore(body) });
  };

  cancelRestore = (_req: Request, res: Response): void => {
    this.service.cancelRestore();
    res.json({ data: { status: 'ok' } });
  };
}
