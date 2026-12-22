import type { Request, Response } from 'express';
import type { TransferService } from '../services/transfer.service.js';

export class TransferController {
  constructor(private readonly service: TransferService) {}

  list = (req: Request, res: Response): void => {
    const rows = this.service.list(req.actor!.branchId);
    res.status(200).json({ data: rows });
  };

  send = (req: Request, res: Response): void => {
    const result = this.service.send(req.body, req.actor!);
    res.status(201).json({ data: result });
  };

  receive = (req: Request, res: Response): void => {
    this.service.receive(req.params['id']!, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };
}
