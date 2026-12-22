import type { Request, Response } from 'express';
import type { InventoryService } from '../services/inventory.service.js';

export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  stockOnHand = (req: Request, res: Response): void => {
    const branchId = req.query['branchId'] as string ?? req.actor!.branchId;
    const productId = req.query['productId'] as string | undefined;
    const withDetails = req.query['details'] === '1';

    if (productId) {
      const qty = this.service.stockOnHand(branchId, productId);
      res.status(200).json({ data: { branchId, productId, qtyOnHand: qty } });
    } else if (withDetails) {
      const rows = this.service.stockOnHandWithDetails(branchId);
      res.status(200).json({ data: rows });
    } else {
      const rows = this.service.stockOnHandByBranch(branchId);
      res.status(200).json({ data: rows });
    }
  };
}
