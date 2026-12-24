-- Indexes for the report, dashboard and cash-position queries. Each one backs a join or range filter
-- those queries use; sale_items had no index on sale_id at all (every sales report joins on it).
CREATE INDEX IF NOT EXISTS ix_sale_items_sale        ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS ix_sale_items_product     ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS ix_payments_branch_recv   ON payments(branch_id, received_at);
CREATE INDEX IF NOT EXISTS ix_payments_plan          ON payments(plan_id);
CREATE INDEX IF NOT EXISTS ix_stock_mov_branch_date  ON stock_movements(branch_id, created_at);
CREATE INDEX IF NOT EXISTS ix_sale_returns_sale      ON sale_returns(sale_id);
CREATE INDEX IF NOT EXISTS ix_audit_created          ON audit_log(created_at);

-- Web only: failed-login counters for rate limiting. Serverless instances share no memory, so the
-- counter lives in Postgres. One row per (ip, email) key; the row is reset when its window expires.
CREATE TABLE IF NOT EXISTS login_attempts (
    key           TEXT PRIMARY KEY,
    window_start  TEXT NOT NULL,
    attempts      INTEGER NOT NULL
);
