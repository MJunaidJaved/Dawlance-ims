import type { Request, Response } from 'express';
import type { SettingService } from '../services/setting.service.js';
import type { ScopeType } from '../models/setting.model.js';

export class SettingController {
  constructor(private readonly service: SettingService) {}

  resolve = (req: Request, res: Response): void => {
    const key = req.query['key'] as string;
    const scope = {
      branchId: req.query['branchId'] as string | undefined,
      categoryId: req.query['categoryId'] as string | undefined,
      productId: req.query['productId'] as string | undefined,
    };
    const value = this.service.resolve(key, scope);
    res.status(200).json({ data: { key, value: value ?? null } });
  };

  set = (req: Request, res: Response): void => {
    const { scopeType, scopeId, key, value } = req.body as {
      scopeType: ScopeType; scopeId: string | null; key: string; value: string;
    };
    this.service.set(scopeType, scopeId, key, value, req.actor!.userId);
    res.status(200).json({ data: { status: 'ok' } });
  };
}
