import { BaseRepository } from './base.repository.js';
import type { InstallmentPlanRow, InstallmentScheduleRow } from '../models/installment.model.js';
import type { Db } from '../db/connection.js';

export class InstallmentRepository extends BaseRepository<InstallmentPlanRow> {
  protected readonly table = 'installment_plans';

  constructor(db: Db) {
    super(db);
  }

  insert(row: InstallmentPlanRow): void {
    this.stmt(
      `INSERT INTO installment_plans (id, sale_id, version, parent_plan_id, status, start_date,
       financed_amount, advance_amount, installments_count, frequency, installment_amount,
       terms_snapshot, restructure_reason, approved_by, created_by, device_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.id, row.sale_id, row.version, row.parent_plan_id, row.status, row.start_date,
      row.financed_amount, row.advance_amount, row.installments_count, row.frequency,
      row.installment_amount, row.terms_snapshot, row.restructure_reason, row.approved_by,
      row.created_by, row.device_id, row.created_at,
    );
  }

  insertScheduleRow(row: InstallmentScheduleRow): void {
    this.stmt(
      `INSERT INTO installment_schedule (id, plan_id, seq_no, due_date, amount_due)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(row.id, row.plan_id, row.seq_no, row.due_date, row.amount_due);
  }

  findScheduleByPlan(planId: string): InstallmentScheduleRow[] {
    return this.stmt(
      'SELECT * FROM installment_schedule WHERE plan_id = ? ORDER BY seq_no',
    ).all(planId) as InstallmentScheduleRow[];
  }

  findBySale(saleId: string): InstallmentPlanRow[] {
    return this.stmt(
      'SELECT * FROM installment_plans WHERE sale_id = ? ORDER BY version',
    ).all(saleId) as InstallmentPlanRow[];
  }

  findByCustomer(customerId: string): CustomerInstallmentRow[] {
    return this.stmt(
      `SELECT
         ip.id, ip.sale_id, ip.version, ip.status, ip.start_date,
         ip.financed_amount, ip.advance_amount, ip.installments_count,
         ip.frequency, ip.installment_amount, ip.terms_snapshot,
         s.sale_no,
         GROUP_CONCAT(DISTINCT p.name) AS product_names
       FROM installment_plans ip
       JOIN sales s ON s.id = ip.sale_id
       LEFT JOIN sale_items si ON si.sale_id = s.id
       LEFT JOIN products p ON p.id = si.product_id
       WHERE s.customer_id = ?
       GROUP BY ip.id
       ORDER BY ip.start_date DESC`,
    ).all(customerId) as CustomerInstallmentRow[];
  }

  listTemplates(): PlanTemplateRow[] {
    return this.stmt(
      `SELECT id, name, sale_type, pricing_method, markup_value,
              installments_count, frequency, advance_value, advance_type, guarantors_required, credit_days, is_active
       FROM plan_templates
       WHERE is_active = 1 AND deleted_at IS NULL
       ORDER BY sale_type, installments_count`,
    ).all() as PlanTemplateRow[];
  }

  listPlans(branchId: string): PlanListRow[] {
    return this.stmt(
      `SELECT
         ip.id, ip.status, ip.start_date, ip.financed_amount, ip.advance_amount,
         ip.installments_count, ip.frequency, ip.installment_amount,
         s.sale_no, s.customer_id,
         c.name AS customer_name,
         (SELECT MIN(sch.due_date) FROM installment_schedule sch
          WHERE sch.plan_id = ip.id
            AND sch.due_date >= date('now')
            AND sch.id NOT IN (
              SELECT ep.plan_id FROM v_effective_payments ep WHERE ep.plan_id = ip.id
            )
         ) AS next_due_date,
         COALESCE((SELECT SUM(ep.amount) FROM v_effective_payments ep WHERE ep.plan_id = ip.id), 0) AS paid_amount
       FROM installment_plans ip
       JOIN sales s ON s.id = ip.sale_id
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.branch_id = ?
       ORDER BY ip.created_at DESC`,
    ).all(branchId) as PlanListRow[];
  }
}

export interface PlanTemplateRow {
  id: string; name: string; sale_type: string; pricing_method: string;
  markup_value: number; installments_count: number | null; frequency: string;
  advance_value: number; advance_type: string; guarantors_required: number; credit_days: number | null; is_active: number;
}

export interface PlanListRow {
  id: string; status: string; start_date: string;
  financed_amount: number; advance_amount: number;
  installments_count: number; frequency: string; installment_amount: number;
  sale_no: string; customer_id: string; customer_name: string | null;
  next_due_date: string | null; paid_amount: number;
}

export interface CustomerInstallmentRow {
  id: string;
  sale_id: string;
  version: number;
  status: string;
  start_date: string;
  financed_amount: number;
  advance_amount: number;
  installments_count: number;
  frequency: string;
  installment_amount: number;
  terms_snapshot: string;
  sale_no: string;
  product_names: string | null;
}
