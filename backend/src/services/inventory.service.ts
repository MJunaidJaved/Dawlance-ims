import type { InventoryRepository } from '../repositories/inventory.repository.js';
import type { StockOnHandRow } from '../models/inventory.model.js';
import { ValidationError } from '../utils/AppError.js';

export class InventoryService {
  constructor(private readonly repo: InventoryRepository) {}

  stockOnHand(branchId: string, productId: string): number {
    return this.repo.stockOnHand(branchId, productId);
  }

  stockOnHandByBranch(branchId: string): StockOnHandRow[] {
    return this.repo.stockOnHandByBranch(branchId);
  }

  stockOnHandWithDetails(branchId: string) {
    return this.repo.stockOnHandWithDetails(branchId);
  }

  assertAvailable(branchId: string, productId: string, qty: number): void {
    const onHand = this.repo.stockOnHand(branchId, productId);
    if (onHand < qty) {
      throw new ValidationError(
        'INSUFFICIENT_STOCK',
        `Only ${onHand} available, requested ${qty}`,
        { branchId, productId, available: onHand, requested: qty },
      );
    }
  }

  assertUnitAvailable(unitId: string): void {
    const unit = this.repo.findUnitById(unitId);
    if (!unit || unit.status !== 'in_stock') {
      throw new ValidationError(
        'UNIT_NOT_AVAILABLE',
        `Stock unit ${unitId} is not available for sale`,
        { unitId, status: unit?.status ?? 'not_found' },
      );
    }
  }
}
