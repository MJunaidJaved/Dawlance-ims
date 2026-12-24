import type { SaleReturnRepository } from '../repositories/saleReturn.repository.js';
import type { InventoryRepository } from '../repositories/inventory.repository.js';
import type { DocSequenceRepository } from '../repositories/docSequence.repository.js';
import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import type { SaleRepository } from '../repositories/sale.repository.js';
import { NotFoundError, ValidationError } from '../utils/AppError.js';

interface ReturnItemInput {
  readonly saleItemId: string;
  readonly quantity: number;
  readonly condition: 'good' | 'damaged';
}

interface CreateSaleReturnInput {
  readonly saleId: string;
  readonly returnDate: string;
  readonly reason: string;
  readonly refundAmount: number;
  readonly refundMethod?: 'cash' | 'bank' | 'jazzcash' | 'easypaisa' | 'adjust_balance';
  readonly items: readonly ReturnItemInput[];
}

export class SaleReturnService {
  constructor(
    private readonly returnRepo: SaleReturnRepository,
    private readonly saleRepo: SaleRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateSaleReturnInput, actor: Actor): { id: string; returnNo: string } {
    const returnId = this.ids.next();
    const now = this.clock.nowIso();

    const sale = this.saleRepo.findById(input.saleId);
    if (!sale) throw new NotFoundError('Sale', input.saleId);

    for (const item of input.items) {
      const saleItem = this.returnRepo['db'].prepare('SELECT quantity FROM sale_items WHERE id = ?').get(item.saleItemId) as { quantity: number } | undefined;
      if (!saleItem) throw new NotFoundError('SaleItem', item.saleItemId);
      const alreadyReturned = this.returnRepo.returnedQtyBySaleItem(item.saleItemId);
      const returnable = saleItem.quantity - alreadyReturned;
      if (item.quantity > returnable) {
        throw new ValidationError('RETURN_QTY_EXCEEDED', `Cannot return ${item.quantity} — only ${returnable} remaining for sale item ${item.saleItemId}`);
      }
    }

    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);

    const result = this.uow.run(() => {
      const br = this.branchRepo.findById(actor.branchId);
      if (!br) throw new NotFoundError('Branch', actor.branchId);

      const returnNo = this.docSeq.next(actor.deviceId, 'return', br.code, device.code);

      this.returnRepo.insert({
        id: returnId,
        return_no: returnNo,
        sale_id: input.saleId,
        return_date: input.returnDate,
        reason: input.reason,
        refund_amount: input.refundAmount,
        refund_method: input.refundMethod ?? null,
        approved_by: actor.userId,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      for (const item of input.items) {
        this.returnRepo.insertItem({
          id: this.ids.next(),
          return_id: returnId,
          sale_item_id: item.saleItemId,
          quantity: item.quantity,
          condition: item.condition,
        });

        // stock_movement: items come back into stock
        this.inventoryRepo.insertMovement({
          id: this.ids.next(),
          branch_id: actor.branchId,
          product_id: this.getProductFromSaleItem(item.saleItemId),
          stock_unit_id: this.getStockUnitFromSaleItem(item.saleItemId),
          qty_change: item.quantity,
          movement_type: 'sale_return',
          ref_type: 'sale_return',
          ref_id: returnId,
          unit_cost: null,
          reason: input.reason,
          approved_by: actor.userId,
          created_by: actor.userId,
          device_id: actor.deviceId,
          created_at: now,
          server_received_at: null,
        });
      }

      this.audit.write({
        tableName: 'sale_returns',
        recordId: returnId,
        action: 'insert',
        newValues: { return_no: returnNo, sale_id: input.saleId, reason: input.reason },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: returnId, returnNo };
    });

    return result;
  }

  private getProductFromSaleItem(saleItemId: string): string {
    const row = this.returnRepo['db'].prepare('SELECT product_id FROM sale_items WHERE id = ?').get(saleItemId) as { product_id: string } | undefined;
    if (!row) throw new NotFoundError('SaleItem', saleItemId);
    return row.product_id;
  }

  private getStockUnitFromSaleItem(saleItemId: string): string | null {
    const row = this.returnRepo['db'].prepare('SELECT stock_unit_id FROM sale_items WHERE id = ?').get(saleItemId) as { stock_unit_id: string | null } | undefined;
    return row?.stock_unit_id ?? null;
  }

  findById(id: string) {
    const row = this.returnRepo.findById(id);
    if (!row) throw new NotFoundError('SaleReturn', id);
    return row;
  }
}
