import type { RepossessionRepository } from '../repositories/repossession.repository.js';
import type { InventoryRepository } from '../repositories/inventory.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreateRepossessionInput {
  readonly saleId: string;
  readonly planId?: string;
  readonly stockUnitId?: string;
  readonly repossessedOn: string;
  readonly conditionNotes?: string;
  readonly assessedValue: number;
  readonly totalPaidSoFar: number;
  readonly outcome: 'balance_written_off' | 'customer_still_owes' | 'refund_to_customer' | 'settled';
  readonly outcomeAmount: number;
  readonly reason: string;
}

export class RepossessionService {
  constructor(
    private readonly repoRepo: RepossessionRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateRepossessionInput, actor: Actor): { id: string } {
    const repoId = this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.repoRepo.insert({
        id: repoId,
        sale_id: input.saleId,
        plan_id: input.planId ?? null,
        stock_unit_id: input.stockUnitId ?? null,
        repossessed_on: input.repossessedOn,
        condition_notes: input.conditionNotes ?? null,
        assessed_value: input.assessedValue,
        total_paid_so_far: input.totalPaidSoFar,
        outcome: input.outcome,
        outcome_amount: input.outcomeAmount,
        approved_by: actor.userId,
        created_by: actor.userId,
        device_id: actor.deviceId,
        created_at: now,
        server_received_at: null,
      });

      if (input.stockUnitId) {
        this.inventoryRepo.insertMovement({
          id: this.ids.next(),
          branch_id: actor.branchId,
          product_id: this.getProductFromUnit(input.stockUnitId),
          stock_unit_id: input.stockUnitId,
          qty_change: 1,
          movement_type: 'repossession',
          ref_type: 'repossession',
          ref_id: repoId,
          unit_cost: null,
          reason: input.reason,
          approved_by: actor.userId,
          created_by: actor.userId,
          device_id: actor.deviceId,
          created_at: now,
          server_received_at: null,
        });

        this.inventoryRepo.updateUnitStatus(input.stockUnitId, 'repossessed', actor.branchId, now);
      }

      this.audit.write({
        tableName: 'repossessions',
        recordId: repoId,
        action: 'insert',
        newValues: { sale_id: input.saleId, outcome: input.outcome, reason: input.reason },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: repoId };
  }

  private getProductFromUnit(stockUnitId: string): string {
    const row = this.repoRepo['db'].prepare('SELECT product_id FROM stock_units WHERE id = ?').get(stockUnitId) as { product_id: string } | undefined;
    if (!row) throw new NotFoundError('StockUnit', stockUnitId);
    return row.product_id;
  }

  findById(id: string) {
    const row = this.repoRepo.findById(id);
    if (!row) throw new NotFoundError('Repossession', id);
    return row;
  }
}
