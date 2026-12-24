import type { Request, Response } from 'express';
import type { TransferService } from '../services/transfer.service.js';
import { sendTransferSchema, validateBody } from '../validators/schemas.js';

export class TransferController {
  constructor(private readonly service: TransferService) {}

  list = (req: Request, res: Response): void => {
    const rows = this.service.list(req.actor!.branchId);
    res.status(200).json({ data: rows });
  };

  send = (req: Request, res: Response): void => {
    const input = validateBody(sendTransferSchema, req.body);
    const result = this.service.send(input, req.actor!);
    res.status(201).json({ data: result });
  };

  receive = (req: Request, res: Response): void => {
    this.service.receive(req.params['id']!, req.actor!);
    res.status(200).json({ data: { status: 'ok' } });
  };
}
