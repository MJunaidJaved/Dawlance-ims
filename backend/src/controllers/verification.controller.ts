import type { Request, Response } from 'express';
import type { VerificationService } from '../services/verification.service.js';

export class VerificationController {
  constructor(private readonly service: VerificationService) {}

  verify = (req: Request, res: Response): void => {
    const result = this.service.verify(req.params['id']!, req.body, req.actor!);
    res.status(200).json({ data: result });
  };
}
