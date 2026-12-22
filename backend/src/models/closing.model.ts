export interface DayClosingRow {
  id: string;
  closing_no: string;
  branch_id: string;
  device_id: string;
  business_date: string;
  opening_cash: number;
  system_cash_in: number;
  system_cash_out: number;
  counted_cash: number;
  difference: number;
  explanation: string | null;
  closed_by: string;
  created_at: string;
  server_received_at: string | null;
}
