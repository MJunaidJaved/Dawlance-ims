export interface ExpenseRow {
  id: string;
  branch_id: string;
  expense_date: string;
  category: string;
  description: string | null;
  amount: number;
  paid_from_cash: number;
  created_by: string;
  device_id: string;
  created_at: string;
  server_received_at: string | null;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
}

export interface ExpenseListRow extends ExpenseRow {
  created_by_name: string | null;
}

export interface ExpenseCategoryTotal {
  category: string;
  entries: number;
  amount: number;
}
