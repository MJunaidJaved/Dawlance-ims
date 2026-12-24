import type { PlanTemplateRepository } from '../repositories/planTemplate.repository.js';
import type { AuditWriter } from './audit.writer.js';
import type { UnitOfWork } from '../db/transaction.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import type { Actor } from '../types/express.js';
import { DEFAULT_PLANS, defaultPlanId } from '../data/default-plans.js';
import { NotFoundError } from '../utils/AppError.js';

interface CreatePlanTemplateInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly saleType: 'installment' | 'credit';
  readonly pricingMethod?: string | undefined;
  readonly markupValue?: number | undefined;
  readonly markupOn?: string | undefined;
  readonly installmentsCount?: number | undefined;
  readonly frequency?: string | undefined;
  readonly roundingUnit?: number | undefined;
  readonly roundingRemainderTo?: string | undefined;
  readonly advanceType?: string | undefined;
  readonly advanceValue?: number | undefined;
  readonly advanceIsMinimum?: number | undefined;
  readonly guarantorsRequired?: number | undefined;
  readonly requiredDocuments?: string[] | undefined;
  readonly lateFeeType?: string | undefined;
  readonly lateFeeValue?: number | undefined;
  readonly lateFeeMax?: number | undefined;
  readonly graceDays?: number | undefined;
  readonly defaultAfterMissed?: number | undefined;
  readonly earlySettleType?: string | undefined;
  readonly earlySettleValue?: number | undefined;
  readonly creditDays?: number | undefined;
  readonly salespersonCanEdit?: number | undefined;
}

export class PlanTemplateService {
  constructor(
    private readonly repo: PlanTemplateRepository,
    private readonly audit: AuditWriter,
    private readonly uow: UnitOfWork,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreatePlanTemplateInput, actor: Actor): { id: string } {
    const tmplId = input.id ?? this.ids.next();
    const now = this.clock.nowIso();

    this.uow.run(() => {
      this.repo.insert({
        id: tmplId,
        name: input.name,
        sale_type: input.saleType,
        pricing_method: this.mapPricingMethod(input.pricingMethod ?? 'none'),
        markup_value: input.markupValue ?? 0,
        markup_on: input.markupOn ?? 'after_advance',
        installments_count: input.installmentsCount ?? null,
        frequency: input.frequency ?? 'monthly',
        rounding_unit: input.roundingUnit ?? 10000,
        rounding_remainder_to: input.roundingRemainderTo ?? 'last',
        advance_type: input.advanceType ?? 'none',
        advance_value: input.advanceValue ?? 0,
        advance_is_minimum: input.advanceIsMinimum ?? 1,
        guarantors_required: input.guarantorsRequired ?? 0,
        required_documents: JSON.stringify(input.requiredDocuments ?? []),
        late_fee_type: input.lateFeeType ?? 'none',
        late_fee_value: input.lateFeeValue ?? 0,
        late_fee_max: input.lateFeeMax ?? null,
        grace_days: input.graceDays ?? 0,
        default_after_missed: input.defaultAfterMissed ?? null,
        early_settle_type: input.earlySettleType ?? 'none',
        early_settle_value: input.earlySettleValue ?? 0,
        credit_days: input.creditDays ?? null,
        salesperson_can_edit: input.salespersonCanEdit ?? 0,
        is_active: 1,
        created_by: actor.userId,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      });

      this.audit.write({
        tableName: 'plan_templates',
        recordId: tmplId,
        action: 'insert',
        newValues: { name: input.name },
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });

    return { id: tmplId };
  }

  update(id: string, fields: Record<string, unknown>, actor: Actor): void {
    const existing = this.repo.findById(id);
    if (!existing) throw new NotFoundError('PlanTemplate', id);

    const mapped = this.mapInputToColumns(fields);
    const now = this.clock.nowIso();
    this.uow.run(() => {
      this.repo.update(id, { ...mapped, updated_at: now });
      this.audit.write({
        tableName: 'plan_templates',
        recordId: id,
        action: 'update',
        oldValues: { markup_value: existing.markup_value },
        newValues: mapped,
        userId: actor.userId,
        deviceId: actor.deviceId,
      });
    });
  }

  private mapInputToColumns(input: Record<string, unknown>): Record<string, unknown> {
    const keyMap: Record<string, string> = {
      markupValue: 'markup_value',
      markupOn: 'markup_on',
      installmentsCount: 'installments_count',
      advanceType: 'advance_type',
      advanceValue: 'advance_value',
      advanceIsMinimum: 'advance_is_minimum',
      guarantorsRequired: 'guarantors_required',
      lateFeeType: 'late_fee_type',
      lateFeeValue: 'late_fee_value',
      lateFeeMax: 'late_fee_max',
      graceDays: 'grace_days',
      pricingMethod: 'pricing_method',
      name: 'name',
      frequency: 'frequency',
    };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      const col = keyMap[k] ?? k;
      out[col] = v;
    }
    return out;
  }

  findById(id: string) {
    const row = this.repo.findById(id);
    if (!row) throw new NotFoundError('PlanTemplate', id);
    return row;
  }

  listActive() {
    return this.repo.listActive();
  }

  private mapPricingMethod(method: string): string {
    const map: Record<string, string> = {
      fixed_markup_amount: 'markup_fixed_amount',
      fixed_installment_price: 'fixed_price',
      percent_markup_total: 'markup_total_pct',
      percent_per_month: 'markup_monthly_pct',
      none: 'none',
    };
    return map[method] ?? method;
  }

  /** Adds the standard starting plans that are missing. Safe to run any number of times; never touches existing ones. */
  ensureDefaults(actor: Actor): { created: number } {
    const now = this.clock.nowIso();
    let created = 0;
    this.uow.run(() => {
      for (const d of DEFAULT_PLANS) {
        const id = defaultPlanId(d.key);
        if (this.repo.exists(id)) continue;
        this.repo.insert({
          id, name: d.name, sale_type: d.saleType, pricing_method: 'none', markup_value: 0, markup_on: 'after_advance',
          installments_count: d.installments, frequency: 'monthly', rounding_unit: 10000, rounding_remainder_to: 'last',
          advance_type: 'none', advance_value: 0, advance_is_minimum: 1, guarantors_required: 0, required_documents: '[]',
          late_fee_type: 'none', late_fee_value: 0, late_fee_max: null, grace_days: 0, default_after_missed: null,
          early_settle_type: 'none', early_settle_value: 0, credit_days: d.creditDays, salesperson_can_edit: 0, is_active: 1,
          created_by: actor.userId, created_at: now, updated_at: now, deleted_at: null,
        });
        this.audit.write({ tableName: 'plan_templates', recordId: id, action: 'insert', newValues: { name: d.name, standard: true }, userId: actor.userId, deviceId: actor.deviceId });
        created += 1;
      }
    });
    return { created };
  }
}
