import { BaseRepository } from './base.repository.js';
import type { PlanTemplateRow } from '../models/planTemplate.model.js';
import type { Db } from '../db/connection.js';

export class PlanTemplateRepository extends BaseRepository<PlanTemplateRow> {
  protected readonly table = 'plan_templates';

  constructor(db: Db) {
    super(db);
  }

  /** True if a template with this id exists (deleted ones count, so a removed default is not silently re-created). */
  exists(id: string): boolean {
    return this.stmt('SELECT 1 FROM plan_templates WHERE id = ?').get(id) !== undefined;
  }

  insert(row: PlanTemplateRow): void {
    this.stmt(
      `INSERT INTO plan_templates (id, name, sale_type, pricing_method, markup_value, markup_on,
       installments_count, frequency, rounding_unit, rounding_remainder_to,
       advance_type, advance_value, advance_is_minimum,
       guarantors_required, required_documents,
       late_fee_type, late_fee_value, late_fee_max, grace_days,
       default_after_missed, early_settle_type, early_settle_value,
       credit_days, salesperson_can_edit, is_active,
       created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.name, row.sale_type, row.pricing_method, row.markup_value, row.markup_on,
      row.installments_count, row.frequency, row.rounding_unit, row.rounding_remainder_to,
      row.advance_type, row.advance_value, row.advance_is_minimum,
      row.guarantors_required, row.required_documents,
      row.late_fee_type, row.late_fee_value, row.late_fee_max, row.grace_days,
      row.default_after_missed, row.early_settle_type, row.early_settle_value,
      row.credit_days, row.salesperson_can_edit, row.is_active,
      row.created_by, row.created_at, row.updated_at,
    );
  }

  listActive(): { id: string; name: string; duration_months: number; markup_bps: number; min_advance_bps: number; requires_guarantor: boolean }[] {
    const rows = this.stmt(
      `SELECT id, name, installments_count, pricing_method, markup_value,
              advance_type, advance_value, guarantors_required
       FROM plan_templates
       WHERE is_active = 1 AND deleted_at IS NULL
       ORDER BY name`,
    ).all() as { id: string; name: string; installments_count: number | null; pricing_method: string; markup_value: number; advance_type: string; advance_value: number; guarantors_required: number }[];

    return rows.map(r => ({
      id: r.id,
      name: r.name,
      duration_months: r.installments_count ?? 0,
      markup_bps: r.pricing_method === 'markup_total_pct' || r.pricing_method === 'markup_monthly_pct' ? r.markup_value : 0,
      min_advance_bps: r.advance_type === 'percent' ? r.advance_value * 100 : 0,
      requires_guarantor: r.guarantors_required > 0,
    }));
  }

  update(id: string, fields: Record<string, unknown>): void {
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const [k, v] of Object.entries(fields)) {
      sets.push(`${k} = ?`);
      vals.push(v);
    }
    if (sets.length === 0) return;
    vals.push(id);
    this.stmt(`UPDATE plan_templates SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  }
}
