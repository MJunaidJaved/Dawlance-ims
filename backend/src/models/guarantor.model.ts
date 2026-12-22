export interface GuarantorRow {
  readonly id: string;
  readonly customer_id: string | null;
  readonly full_name: string;
  readonly cnic: string | null;
  readonly phone: string;
  readonly address: string | null;
  readonly occupation: string | null;
  readonly created_by: string;
  readonly device_id: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly server_received_at: string | null;
  readonly deleted_at: string | null;
}
