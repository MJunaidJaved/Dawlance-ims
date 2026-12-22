export interface InstallmentPlanRow {
  readonly id: string;
  readonly sale_id: string;
  readonly version: number;
  readonly parent_plan_id: string | null;
  readonly status: 'active' | 'completed' | 'restructured' | 'defaulted' | 'repossessed' | 'cancelled';
  readonly start_date: string;
  readonly financed_amount: number;
  readonly advance_amount: number;
  readonly installments_count: number;
  readonly frequency: string;
  readonly installment_amount: number;
  readonly terms_snapshot: string;
  readonly restructure_reason: string | null;
  readonly approved_by: string | null;
  readonly created_by: string;
  readonly device_id: string;
  readonly created_at: string;
  readonly server_received_at: string | null;
}

export interface InstallmentScheduleRow {
  readonly id: string;
  readonly plan_id: string;
  readonly seq_no: number;
  readonly due_date: string;
  readonly amount_due: number;
}
