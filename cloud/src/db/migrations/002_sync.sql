-- Device credentials for sync authentication
CREATE TABLE device_credentials (
    device_id       TEXT PRIMARY KEY REFERENCES devices(id),
    token_hash      TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    revoked_at      TEXT
);

-- Global sync ordering — each synced row gets a server_seq on arrival
CREATE TABLE sync_log (
    server_seq      BIGSERIAL PRIMARY KEY,
    table_name      TEXT NOT NULL,
    record_id       TEXT NOT NULL,
    device_id       TEXT NOT NULL,
    operation       TEXT NOT NULL CHECK (operation IN ('insert','update')),
    received_at     TEXT NOT NULL
);
CREATE INDEX ix_sync_log_seq ON sync_log(server_seq);

-- Drop the unique payment transaction_ref index
-- (conflicts are detected and recorded instead of blocking sync)
DROP INDEX IF EXISTS ux_payments_txn;

-- Enable RLS on every data table
DO $$
DECLARE t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'company','branches','devices','roles','users','user_branches','settings',
    'import_batches','categories','products','suppliers',
    'purchases','purchase_items','stock_units','stock_movements',
    'stock_transfers','stock_transfer_items',
    'customers','guarantors','attachments',
    'plan_templates','plan_template_scopes','product_plan_prices',
    'sales','sale_items','sale_guarantors',
    'installment_plans','installment_schedule',
    'payment_accounts','payments','payment_verifications',
    'balance_adjustments','sale_returns','sale_return_items',
    'repossessions','reversals','supplier_payments','day_closings',
    'audit_log','sync_conflicts','device_credentials','sync_log'
  ]) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY service_full ON %I FOR ALL USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
