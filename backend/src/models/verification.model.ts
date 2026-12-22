export interface PaymentVerificationRow {
  readonly id: string;
  readonly payment_id: string;
  readonly decision: 'verified' | 'rejected';
  readonly reason: string | null;
  readonly decided_by: string;
  readonly device_id: string;
  readonly decided_at: string;
  readonly server_received_at: string | null;
}
