-- Two-way sync: ONE place decides what other devices must pull. A trigger on every synced table writes
-- sync_log, so a change made by the web app, by the sync server, or by hand is seen by every desktop. The
-- code that wrote the row cannot forget, and a retry that changes nothing logs nothing.
--
-- The sync server tags its writes with `SET LOCAL app.device_id = <device>` so that device is not sent its own
-- changes back; anything written without the tag (the web app) is logged as device 'web'.
-- Idempotent: safe to run on a database that already has some of this (the web and cloud migrators share it).

CREATE TABLE IF NOT EXISTS sync_log (
    server_seq      BIGSERIAL PRIMARY KEY,
    table_name      TEXT NOT NULL,
    record_id       TEXT NOT NULL,
    device_id       TEXT NOT NULL,
    operation       TEXT NOT NULL CHECK (operation IN ('insert','update')),
    received_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sync_log_record ON sync_log(table_name, record_id);

CREATE OR REPLACE FUNCTION sync_log_row() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  INSERT INTO sync_log (table_name, record_id, device_id, operation, received_at)
  VALUES (TG_TABLE_NAME, NEW.id, COALESCE(NULLIF(current_setting('app.device_id', true), ''), 'web'),
          CASE TG_OP WHEN 'INSERT' THEN 'insert' ELSE 'update' END,
          to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  RETURN NULL;
END
$fn$;

-- A payment bank reference may legitimately arrive from two devices; both are kept and flagged as a conflict.
DROP INDEX IF EXISTS ux_payments_txn;

DO $do$
DECLARE
  t TEXT;
  all_tables TEXT[] := ARRAY['branches', 'roles', 'users', 'devices', 'categories', 'products', 'suppliers', 'customers', 'guarantors', 'plan_templates', 'settings', 'payment_accounts', 'plan_template_scopes', 'product_plan_prices', 'purchases', 'purchase_items', 'stock_units', 'stock_movements', 'stock_transfers', 'stock_transfer_items', 'sales', 'sale_items', 'installment_plans', 'installment_schedule', 'balance_adjustments', 'payments', 'payment_verifications', 'sale_returns', 'sale_return_items', 'repossessions', 'reversals', 'attachments', 'supplier_payments', 'day_closings', 'expenses', 'audit_log'];
  append_only TEXT[] := ARRAY['sales', 'sale_items', 'payments', 'payment_verifications', 'stock_movements', 'balance_adjustments', 'sale_returns', 'sale_return_items', 'repossessions', 'reversals', 'audit_log'];
BEGIN
  FOREACH t IN ARRAY all_tables LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'id');
    EXECUTE format('DROP TRIGGER IF EXISTS sync_log_ins ON %I', t);
    EXECUTE format('CREATE TRIGGER sync_log_ins AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION sync_log_row()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS sync_log_upd ON %I', t);
    IF NOT (t = ANY (append_only)) THEN
      EXECUTE format('CREATE TRIGGER sync_log_upd AFTER UPDATE ON %I FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION sync_log_row()', t);
    END IF;
  END LOOP;
END
$do$;

-- One-time backfill: rows that existed before this migration (everything the web app wrote) become pullable, so a
-- new or restored PC receives them. Rows already in the log are left alone.
DO $do$
DECLARE
  t TEXT;
  all_tables TEXT[] := ARRAY['branches', 'roles', 'users', 'devices', 'categories', 'products', 'suppliers', 'customers', 'guarantors', 'plan_templates', 'settings', 'payment_accounts', 'plan_template_scopes', 'product_plan_prices', 'purchases', 'purchase_items', 'stock_units', 'stock_movements', 'stock_transfers', 'stock_transfer_items', 'sales', 'sale_items', 'installment_plans', 'installment_schedule', 'balance_adjustments', 'payments', 'payment_verifications', 'sale_returns', 'sale_return_items', 'repossessions', 'reversals', 'attachments', 'supplier_payments', 'day_closings', 'expenses', 'audit_log'];
  stamp TEXT := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
  FOREACH t IN ARRAY all_tables LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t AND column_name = 'id');
    EXECUTE format(
      'INSERT INTO sync_log (table_name, record_id, device_id, operation, received_at)
       SELECT %L, x.id, ''backfill'', ''insert'', %L FROM %I x
       WHERE NOT EXISTS (SELECT 1 FROM sync_log l WHERE l.table_name = %L AND l.record_id = x.id)',
      t, stamp, t, t);
  END LOOP;
END
$do$;
