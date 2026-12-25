import type { Request, Response } from 'express';
import { z } from 'zod';
import type { SyncSetupService } from '../services/syncSetup.service.js';
import { validateBody } from '../validators/schemas.js';

const connectSchema = z.object({
  siteUrl: z.string().trim().min(1).max(300),
  email: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
  deviceName: z.string().trim().min(1).max(100).optional(),
});

const fullSyncSchema = z.object({
  password: z.string().min(1).max(200),
  siteUrl: z.string().trim().max(300).optional(),
  email: z.string().trim().max(200).optional(),
  websitePassword: z.string().max(200).optional(),
  replaceExisting: z.boolean().optional(),
});

export class SyncSetupController {
  constructor(private readonly service: SyncSetupService) {}
  status = (_req: Request, res: Response): void => { res.json({ data: this.service.status() }); };
  connect = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json({ data: await this.service.connect(validateBody(connectSchema, req.body)) });
  };
  fullSync = async (req: Request, res: Response): Promise<void> => {
    const a = req.actor!;
    res.json({ data: await this.service.fullSync({ userId: a.userId, isOwner: a.isOwner }, validateBody(fullSyncSchema, req.body)) });
  };
  verify = async (_req: Request, res: Response): Promise<void> => { res.json({ data: await this.service.verify() }); };
}
