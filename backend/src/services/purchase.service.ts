import type { PurchaseRepository } from '../repositories/purchase.repository.js';
import type { InventoryRepository } from '../repositories/inventory.repository.js';
import type { DocSequenceRepository } from '../repositories/docSequence.repository.js';
import type { DeviceRepository } from '../repositories/device.repository.js';
import type { BranchRepository } from '../repositories/branch.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError, ValidationError } from '../utils/AppError.js';
import { paisa, mulMoney, addMoney, ZERO_PAISA, type Paisa } from '@dawlance/shared';

interface PurchaseItemInput {
  readonly productId: string;
  readonly quantity: number;
  readonly unitCost: number;
  readonly serialNos?: readonly string[] | undefined;
}

interface CreatePurchaseInput {
  readonly supplierId: string;
  readonly supplierInvoiceNo?: string | undefined;
  readonly purchaseDate: string;
  readonly notes?: string | undefined;
  readonly items: readonly PurchaseItemInput[];
}

export class PurchaseService {
  constructor(
    private readonly purchaseRepo: PurchaseRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreatePurchaseInput, actor: Actor): { id: string; purchaseNo: string } {
    if (input.items.length === 0) {
      throw new ValidationError('EMPTY_PURCHASE', 'Purchase must have at least one item');
    }

    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);

    const now = this.clock.nowIso();
    const purchaseId = this.ids.next();

    const result = this.uow.run(() => {
      const br = this.branchRepo.findById(actor.branchId);
      if (!br) throw new NotFoundError('Branch', actor.branchId);

      const purchaseNo = this.docSeq.next(actor.deviceId, 'purchase', br.code, device.code);

      let totalAmount: Paisa = ZERO_PAISA;
      const itemRows: Array<{ id: string; purchase_id: string; product_id: string; quantity: number; unit_cost: number; line_total: number }> = [];

      for (const item of input.items) {
        const lineTotal = mulMoney(paisa(item.unitCost), item.quantity);
        totalAmount = addMoney(totalAmount, lineTotal);
        const itemId = this.ids.next();
        itemRows.push({
          id: itemId,
          purchase_id: purchaseId,
          product_id: item.productId,
          quantity: item.quantity,
          unit_cost: item.unitCost,
          line_total: lineTotal,
        });
      }

      this.purchaseRepo.insert({
        id: purchaseId,
        purchase_no: purchaseNo,
        supplier_id: input.supplierId,
        branch_id: actor.branchId,
        supplier_invoice_no: input.supplierInvoiceNo ?? null,
        purchase_date: input.purchaseDate,
        total_amount: totalAmount,
        notes: input.notes ?? null,
        import_batch_id: null,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      for (let idx = 0; idx < itemRows.length; idx++) {
        const ir = itemRows[idx]!;
        this.purchaseRepo.insertItem(ir);

        const item = input.items[idx]!;

        if (item.serialNos && item.serialNos.length > 0) {
          if (item.serialNos.length !== item.quantity) {
            throw new ValidationError(
              'SERIAL_COUNT_MISMATCH',
              `Expected ${item.quantity} serial numbers for product ${item.productId}, got ${item.serialNos.length}`,
            );
          }
          for (const sn of item.serialNos) {
            const unitId = this.ids.next();
            this.inventoryRepo.insertUnit({
              id: unitId,
              product_id: item.productId,
              serial_no: sn,
              purchase_item_id: ir.id,
              unit_cost: item.unitCost,
              current_branch_id: actor.branchId,
              status: 'in_stock',
              created_at: now,
              updated_at: now,
            });
            this.inventoryRepo.insertMovement({
              id: this.ids.next(),
              branch_id: actor.branchId,
              product_id: item.productId,
              stock_unit_id: unitId,
              qty_change: 1,
              movement_type: 'purchase',
              ref_type: 'purchase',
              ref_id: purchaseId,
              unit_cost: item.unitCost,
              reason: null,
              approved_by: null,
              created_by: actor.userId,
              device_id: actor.deviceId,
              created_at: now,
              server_received_at: null,
            });
          }
        } else {
          this.inventoryRepo.insertMovement({
            id: this.ids.next(),
            branch_id: actor.branchId,
            product_id: item.productId,
            stock_unit_id: null,
            qty_change: item.quantity,
            movement_type: 'purchase',
            ref_type: 'purchase',
            ref_id: purchaseId,
            unit_cost: item.unitCost,
            reason: null,
            approved_by: null,
            created_by: actor.userId,
            device_id: actor.deviceId,
            created_at: now,
            server_received_at: null,
          });
        }
      }

      this.audit.write({
        tableName: 'purchases',
        recordId: purchaseId,
        action: 'insert',
        newValues: { purchase_no: purchaseNo, total_amount: totalAmount, items: itemRows.length },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: purchaseId, purchaseNo };
    });

    return result;
  }

  findById(id: string) {
    const row = this.purchaseRepo.findById(id);
    if (!row) throw new NotFoundError('Purchase', id);
    const items = this.purchaseRepo.findItemsByPurchase(id);
    return { ...row, items };
  }

  list(branchId: string) {
    return this.purchaseRepo.list(branchId);
  }
}
