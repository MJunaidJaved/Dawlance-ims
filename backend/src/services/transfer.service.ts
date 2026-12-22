import type { TransferRepository } from '../repositories/transfer.repository.js';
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

interface TransferItemInput {
  readonly productId: string;
  readonly stockUnitId?: string | undefined;
  readonly quantity: number;
}

interface CreateTransferInput {
  readonly toBranchId: string;
  readonly notes?: string | undefined;
  readonly items: readonly TransferItemInput[];
}

export class TransferService {
  constructor(
    private readonly transferRepo: TransferRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly docSeq: DocSequenceRepository,
    private readonly deviceRepo: DeviceRepository,
    private readonly branchRepo: BranchRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  send(input: CreateTransferInput, actor: Actor): { id: string; transferNo: string } {
    if (input.items.length === 0) {
      throw new ValidationError('EMPTY_TRANSFER', 'Transfer must have at least one item');
    }
    if (input.toBranchId === actor.branchId) {
      throw new ValidationError('SAME_BRANCH', 'Cannot transfer to the same branch');
    }

    const device = this.deviceRepo.findById(actor.deviceId);
    if (!device) throw new NotFoundError('Device', actor.deviceId);

    const toBranch = this.branchRepo.findById(input.toBranchId);
    if (!toBranch) throw new NotFoundError('Branch', input.toBranchId);

    const fromBranch = this.branchRepo.findById(actor.branchId);
    if (!fromBranch) throw new NotFoundError('Branch', actor.branchId);

    const now = this.clock.nowIso();
    const transferId = this.ids.next();

    const result = this.uow.run(() => {
      const transferNo = this.docSeq.next(actor.deviceId, 'transfer', fromBranch.code, device.code);

      this.transferRepo.insert({
        id: transferId,
        transfer_no: transferNo,
        from_branch_id: actor.branchId,
        to_branch_id: input.toBranchId,
        sent_at: now,
        sent_by: actor.userId,
        received_at: null,
        received_by: null,
        status: 'in_transit',
        notes: input.notes ?? null,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      for (const item of input.items) {
        const available = this.inventoryRepo.stockOnHand(actor.branchId, item.productId);
        if (available < item.quantity) {
          throw new ValidationError(
            'INSUFFICIENT_STOCK',
            `Only ${available} of product ${item.productId} at branch, need ${item.quantity}`,
          );
        }

        this.transferRepo.insertItem({
          id: this.ids.next(),
          transfer_id: transferId,
          product_id: item.productId,
          stock_unit_id: item.stockUnitId ?? null,
          quantity: item.quantity,
        });

        if (item.stockUnitId) {
          const unit = this.inventoryRepo.findUnitById(item.stockUnitId);
          if (!unit || unit.status !== 'in_stock') {
            throw new ValidationError('UNIT_NOT_AVAILABLE', `Unit ${item.stockUnitId} not in stock`);
          }
          this.inventoryRepo.updateUnitStatus(item.stockUnitId, 'in_transit', null, now);

          this.inventoryRepo.insertMovement({
            id: this.ids.next(),
            branch_id: actor.branchId,
            product_id: item.productId,
            stock_unit_id: item.stockUnitId,
            qty_change: -1,
            movement_type: 'transfer_out',
            ref_type: 'transfer',
            ref_id: transferId,
            unit_cost: unit.unit_cost,
            reason: null,
            approved_by: null,
            created_by: actor.userId,
            device_id: actor.deviceId,
            created_at: now,
            server_received_at: null,
          });
        } else {
          this.inventoryRepo.insertMovement({
            id: this.ids.next(),
            branch_id: actor.branchId,
            product_id: item.productId,
            stock_unit_id: null,
            qty_change: -item.quantity,
            movement_type: 'transfer_out',
            ref_type: 'transfer',
            ref_id: transferId,
            unit_cost: null,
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
        tableName: 'stock_transfers',
        recordId: transferId,
        action: 'insert',
        newValues: { transfer_no: transferNo, from: actor.branchId, to: input.toBranchId },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });

      return { id: transferId, transferNo };
    });

    return result;
  }

  list(branchId: string) {
    return this.transferRepo.list(branchId);
  }

  receive(transferId: string, actor: Actor): void {
    const transfer = this.transferRepo.findById(transferId);
    if (!transfer) throw new NotFoundError('Transfer', transferId);
    if (transfer.status !== 'in_transit') {
      throw new ValidationError('TRANSFER_NOT_IN_TRANSIT', `Transfer is ${transfer.status}`);
    }
    if (transfer.to_branch_id !== actor.branchId) {
      throw new ValidationError('WRONG_BRANCH', 'Transfer is not addressed to this branch');
    }

    const now = this.clock.nowIso();
    const items = this.transferRepo.findItemsByTransfer(transferId);

    this.uow.run(() => {
      this.transferRepo.updateStatus(transferId, 'received', now, actor.userId);

      for (const item of items) {
        if (item.stock_unit_id) {
          this.inventoryRepo.updateUnitStatus(item.stock_unit_id, 'in_stock', actor.branchId, now);

          const unit = this.inventoryRepo.findUnitById(item.stock_unit_id);
          this.inventoryRepo.insertMovement({
            id: this.ids.next(),
            branch_id: actor.branchId,
            product_id: item.product_id,
            stock_unit_id: item.stock_unit_id,
            qty_change: 1,
            movement_type: 'transfer_in',
            ref_type: 'transfer',
            ref_id: transferId,
            unit_cost: unit?.unit_cost ?? null,
            reason: null,
            approved_by: null,
            created_by: actor.userId,
            device_id: actor.deviceId,
            created_at: now,
            server_received_at: null,
          });
        } else {
          this.inventoryRepo.insertMovement({
            id: this.ids.next(),
            branch_id: actor.branchId,
            product_id: item.product_id,
            stock_unit_id: null,
            qty_change: item.quantity,
            movement_type: 'transfer_in',
            ref_type: 'transfer',
            ref_id: transferId,
            unit_cost: null,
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
        tableName: 'stock_transfers',
        recordId: transferId,
        action: 'update',
        oldValues: { status: 'in_transit' },
        newValues: { status: 'received', received_by: actor.userId },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });
  }
}
