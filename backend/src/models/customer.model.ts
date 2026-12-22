export interface CustomerRow {
  readonly id: string;
  readonly customer_code: string;
  readonly full_name: string;
  readonly father_or_husband: string | null;
  readonly cnic: string | null;
  readonly phone: string;
  readonly phone_alt: string | null;
  readonly address: string | null;
  readonly work_address: string | null;
  readonly occupation: string | null;
  readonly monthly_income: number | null;
  readonly credit_limit: number | null;
  readonly status: 'active' | 'blacklisted' | 'inactive';
  readonly notes: string | null;
  readonly home_branch_id: string | null;
  readonly import_batch_id: string | null;
  readonly created_by: string;
  readonly updated_by: string | null;
  readonly device_id: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly server_received_at: string | null;
  readonly deleted_at: string | null;
}
