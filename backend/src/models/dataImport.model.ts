export interface ImportBatchRow {
  id: string;
  import_type: 'products' | 'opening_stock' | 'customers' | 'guarantors' | 'running_installments' | 'credit_balances' | 'suppliers';
  file_name: string;
  total_rows: number;
  imported_rows: number;
  error_rows: number;
  errors: string | null;
  status: 'validated' | 'imported' | 'failed' | 'rolled_back';
  imported_by: string;
  device_id: string;
  created_at: string;
  server_received_at: string | null;
}
