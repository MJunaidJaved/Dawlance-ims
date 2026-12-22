-- Cloud schema: Postgres version of the Dawlance schema
-- Local-only tables (sync_outbox, sync_state, document_sequences) are excluded.

CREATE TABLE company (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    phone               TEXT,
    address             TEXT,
    receipt_footer      TEXT,
    multi_branch        INTEGER NOT NULL DEFAULT 0,
    currency            TEXT NOT NULL DEFAULT 'PKR',
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE branches (
    id                  TEXT PRIMARY KEY,
    code                TEXT NOT NULL UNIQUE,
    name                TEXT NOT NULL,
    phone               TEXT,
    address             TEXT,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE devices (
    id                  TEXT PRIMARY KEY,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    code                TEXT NOT NULL,
    name                TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
    max_offline_hours   INTEGER NOT NULL DEFAULT 72,
    last_sync_at        TEXT,
    registered_by       TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (branch_id, code)
);

CREATE TABLE roles (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL UNIQUE,
    permissions         TEXT NOT NULL,
    is_system           INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE users (
    id                  TEXT PRIMARY KEY,
    full_name           TEXT NOT NULL,
    username            TEXT NOT NULL UNIQUE,
    password_hash       TEXT NOT NULL,
    phone               TEXT,
    role_id             TEXT NOT NULL REFERENCES roles(id),
    all_branches        INTEGER NOT NULL DEFAULT 0,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE user_branches (
    user_id             TEXT NOT NULL REFERENCES users(id),
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    PRIMARY KEY (user_id, branch_id)
);

CREATE TABLE settings (
    id                  TEXT PRIMARY KEY,
    scope_type          TEXT NOT NULL CHECK (scope_type IN ('company','branch','category','product')),
    scope_id            TEXT,
    key                 TEXT NOT NULL,
    value               TEXT NOT NULL,
    updated_by          TEXT REFERENCES users(id),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (scope_type, scope_id, key)
);

CREATE TABLE import_batches (
    id                  TEXT PRIMARY KEY,
    import_type         TEXT NOT NULL CHECK (import_type IN ('products','opening_stock','customers','guarantors','running_installments','credit_balances','suppliers')),
    file_name           TEXT NOT NULL,
    total_rows          INTEGER NOT NULL,
    imported_rows       INTEGER NOT NULL DEFAULT 0,
    error_rows          INTEGER NOT NULL DEFAULT 0,
    errors              TEXT,
    status              TEXT NOT NULL CHECK (status IN ('validated','imported','failed','rolled_back')),
    imported_by         TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);

CREATE TABLE categories (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL UNIQUE,
    parent_id           TEXT REFERENCES categories(id),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE products (
    id                  TEXT PRIMARY KEY,
    category_id         TEXT NOT NULL REFERENCES categories(id),
    brand               TEXT NOT NULL DEFAULT 'Dawlance',
    model_code          TEXT NOT NULL UNIQUE,
    name                TEXT NOT NULL,
    is_serialized       INTEGER NOT NULL DEFAULT 1,
    cost_price          INTEGER NOT NULL DEFAULT 0,
    cash_price          INTEGER NOT NULL,
    min_cash_price      INTEGER,
    reorder_level       INTEGER NOT NULL DEFAULT 0,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE suppliers (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    phone               TEXT,
    address             TEXT,
    opening_balance     INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE purchases (
    id                  TEXT PRIMARY KEY,
    purchase_no         TEXT NOT NULL UNIQUE,
    supplier_id         TEXT NOT NULL REFERENCES suppliers(id),
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    supplier_invoice_no TEXT,
    purchase_date       TEXT NOT NULL,
    total_amount        INTEGER NOT NULL,
    notes               TEXT,
    import_batch_id     TEXT REFERENCES import_batches(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);

CREATE TABLE purchase_items (
    id                  TEXT PRIMARY KEY,
    purchase_id         TEXT NOT NULL REFERENCES purchases(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    quantity            INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost           INTEGER NOT NULL,
    line_total          INTEGER NOT NULL
);

CREATE TABLE stock_units (
    id                  TEXT PRIMARY KEY,
    product_id          TEXT NOT NULL REFERENCES products(id),
    serial_no           TEXT NOT NULL,
    purchase_item_id    TEXT REFERENCES purchase_items(id),
    unit_cost           INTEGER NOT NULL,
    current_branch_id   TEXT REFERENCES branches(id),
    status              TEXT NOT NULL DEFAULT 'in_stock'
                        CHECK (status IN ('in_stock','sold','in_transit','returned_to_supplier','damaged','repossessed')),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (product_id, serial_no)
);

CREATE TABLE stock_movements (
    id                  TEXT PRIMARY KEY,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    stock_unit_id       TEXT REFERENCES stock_units(id),
    qty_change          INTEGER NOT NULL CHECK (qty_change <> 0),
    movement_type       TEXT NOT NULL CHECK (movement_type IN ('opening','purchase','sale','sale_return','transfer_out','transfer_in','repossession','damage','adjustment','return_to_supplier','reversal')),
    ref_type            TEXT,
    ref_id              TEXT,
    unit_cost           INTEGER,
    reason              TEXT,
    approved_by         TEXT REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_stock_mov_branch_product ON stock_movements(branch_id, product_id);
CREATE INDEX ix_stock_mov_unit ON stock_movements(stock_unit_id);

CREATE TABLE stock_transfers (
    id                  TEXT PRIMARY KEY,
    transfer_no         TEXT NOT NULL UNIQUE,
    from_branch_id      TEXT NOT NULL REFERENCES branches(id),
    to_branch_id        TEXT NOT NULL REFERENCES branches(id),
    sent_at             TEXT NOT NULL,
    sent_by             TEXT NOT NULL REFERENCES users(id),
    received_at         TEXT,
    received_by         TEXT REFERENCES users(id),
    status              TEXT NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit','received','cancelled')),
    notes               TEXT,
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    CHECK (from_branch_id <> to_branch_id)
);

CREATE TABLE stock_transfer_items (
    id                  TEXT PRIMARY KEY,
    transfer_id         TEXT NOT NULL REFERENCES stock_transfers(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    stock_unit_id       TEXT REFERENCES stock_units(id),
    quantity            INTEGER NOT NULL CHECK (quantity > 0)
);

CREATE TABLE customers (
    id                  TEXT PRIMARY KEY,
    customer_code       TEXT NOT NULL UNIQUE,
    full_name           TEXT NOT NULL,
    father_or_husband   TEXT,
    cnic                TEXT,
    phone               TEXT NOT NULL,
    phone_alt           TEXT,
    address             TEXT,
    work_address        TEXT,
    occupation          TEXT,
    monthly_income      INTEGER,
    credit_limit        INTEGER,
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blacklisted','inactive')),
    notes               TEXT,
    home_branch_id      TEXT REFERENCES branches(id),
    import_batch_id     TEXT REFERENCES import_batches(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    updated_by          TEXT REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    server_received_at  TEXT,
    deleted_at          TEXT
);
CREATE INDEX ix_customers_cnic  ON customers(cnic);
CREATE INDEX ix_customers_phone ON customers(phone);

CREATE TABLE guarantors (
    id                  TEXT PRIMARY KEY,
    customer_id         TEXT REFERENCES customers(id),
    full_name           TEXT NOT NULL,
    cnic                TEXT,
    phone               TEXT NOT NULL,
    address             TEXT,
    occupation          TEXT,
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    server_received_at  TEXT,
    deleted_at          TEXT
);

CREATE TABLE attachments (
    id                  TEXT PRIMARY KEY,
    owner_type          TEXT NOT NULL CHECK (owner_type IN ('customer','guarantor','sale','payment','repossession','purchase')),
    owner_id            TEXT NOT NULL,
    doc_type            TEXT NOT NULL,
    file_name           TEXT NOT NULL,
    local_path          TEXT,
    cloud_url           TEXT,
    sha256              TEXT,
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_attach_owner ON attachments(owner_type, owner_id);

CREATE TABLE plan_templates (
    id                      TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,
    sale_type               TEXT NOT NULL CHECK (sale_type IN ('installment','credit')),
    pricing_method          TEXT NOT NULL DEFAULT 'none' CHECK (pricing_method IN ('none','fixed_price','markup_total_pct','markup_monthly_pct','markup_fixed_amount')),
    markup_value            INTEGER NOT NULL DEFAULT 0,
    markup_on               TEXT NOT NULL DEFAULT 'after_advance' CHECK (markup_on IN ('full_price','after_advance')),
    installments_count      INTEGER,
    frequency               TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly','monthly')),
    rounding_unit           INTEGER NOT NULL DEFAULT 10000,
    rounding_remainder_to   TEXT NOT NULL DEFAULT 'last' CHECK (rounding_remainder_to IN ('first','last')),
    advance_type            TEXT NOT NULL DEFAULT 'none' CHECK (advance_type IN ('none','percent','fixed')),
    advance_value           INTEGER NOT NULL DEFAULT 0,
    advance_is_minimum      INTEGER NOT NULL DEFAULT 1,
    guarantors_required     INTEGER NOT NULL DEFAULT 0 CHECK (guarantors_required >= 0),
    required_documents      TEXT NOT NULL DEFAULT '[]',
    late_fee_type           TEXT NOT NULL DEFAULT 'none' CHECK (late_fee_type IN ('none','fixed_once','fixed_per_day','pct_once','pct_per_month')),
    late_fee_value          INTEGER NOT NULL DEFAULT 0,
    late_fee_max            INTEGER,
    grace_days              INTEGER NOT NULL DEFAULT 0,
    default_after_missed    INTEGER,
    early_settle_type       TEXT NOT NULL DEFAULT 'none' CHECK (early_settle_type IN ('none','percent_of_remaining_markup','fixed')),
    early_settle_value      INTEGER NOT NULL DEFAULT 0,
    credit_days             INTEGER,
    salesperson_can_edit    INTEGER NOT NULL DEFAULT 0,
    is_active               INTEGER NOT NULL DEFAULT 1,
    created_by              TEXT NOT NULL REFERENCES users(id),
    created_at              TEXT NOT NULL,
    updated_at              TEXT NOT NULL,
    deleted_at              TEXT
);

CREATE TABLE plan_template_scopes (
    plan_template_id    TEXT NOT NULL REFERENCES plan_templates(id),
    scope_type          TEXT NOT NULL CHECK (scope_type IN ('branch','category','product')),
    scope_id            TEXT NOT NULL,
    PRIMARY KEY (plan_template_id, scope_type, scope_id)
);

CREATE TABLE product_plan_prices (
    id                  TEXT PRIMARY KEY,
    plan_template_id    TEXT NOT NULL REFERENCES plan_templates(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    installment_price   INTEGER NOT NULL,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (plan_template_id, product_id)
);

CREATE TABLE sales (
    id                  TEXT PRIMARY KEY,
    sale_no             TEXT NOT NULL UNIQUE,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    customer_id         TEXT REFERENCES customers(id),
    sale_type           TEXT NOT NULL CHECK (sale_type IN ('cash','credit','installment','bank_installment')),
    sale_date           TEXT NOT NULL,
    salesperson_id      TEXT NOT NULL REFERENCES users(id),
    subtotal_cash_price INTEGER NOT NULL,
    discount_amount     INTEGER NOT NULL DEFAULT 0,
    discount_approved_by TEXT REFERENCES users(id),
    markup_amount       INTEGER NOT NULL DEFAULT 0,
    total_payable       INTEGER NOT NULL,
    bank_name           TEXT,
    bank_fee_amount     INTEGER NOT NULL DEFAULT 0,
    plan_template_id    TEXT REFERENCES plan_templates(id),
    is_opening_balance  INTEGER NOT NULL DEFAULT 0,
    import_batch_id     TEXT REFERENCES import_batches(id),
    notes               TEXT,
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    CHECK (sale_type = 'cash' OR customer_id IS NOT NULL)
);
CREATE INDEX ix_sales_customer ON sales(customer_id);
CREATE INDEX ix_sales_branch_date ON sales(branch_id, sale_date);

CREATE TABLE sale_items (
    id                  TEXT PRIMARY KEY,
    sale_id             TEXT NOT NULL REFERENCES sales(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    stock_unit_id       TEXT REFERENCES stock_units(id),
    quantity            INTEGER NOT NULL CHECK (quantity > 0),
    unit_cash_price     INTEGER NOT NULL,
    unit_sale_price     INTEGER NOT NULL,
    unit_cost           INTEGER NOT NULL,
    line_discount       INTEGER NOT NULL DEFAULT 0,
    line_total          INTEGER NOT NULL
);
CREATE INDEX ix_sale_items_unit ON sale_items(stock_unit_id);

CREATE TABLE sale_guarantors (
    sale_id             TEXT NOT NULL REFERENCES sales(id),
    guarantor_id        TEXT NOT NULL REFERENCES guarantors(id),
    relation            TEXT,
    PRIMARY KEY (sale_id, guarantor_id)
);

CREATE TABLE installment_plans (
    id                  TEXT PRIMARY KEY,
    sale_id             TEXT NOT NULL REFERENCES sales(id),
    version             INTEGER NOT NULL DEFAULT 1,
    parent_plan_id      TEXT REFERENCES installment_plans(id),
    status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','restructured','defaulted','repossessed','cancelled')),
    start_date          TEXT NOT NULL,
    financed_amount     INTEGER NOT NULL,
    advance_amount      INTEGER NOT NULL DEFAULT 0,
    installments_count  INTEGER NOT NULL CHECK (installments_count > 0),
    frequency           TEXT NOT NULL CHECK (frequency IN ('weekly','monthly')),
    installment_amount  INTEGER NOT NULL,
    terms_snapshot      TEXT NOT NULL,
    restructure_reason  TEXT,
    approved_by         TEXT REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    UNIQUE (sale_id, version)
);

CREATE TABLE installment_schedule (
    id                  TEXT PRIMARY KEY,
    plan_id             TEXT NOT NULL REFERENCES installment_plans(id),
    seq_no              INTEGER NOT NULL,
    due_date            TEXT NOT NULL,
    amount_due          INTEGER NOT NULL CHECK (amount_due > 0),
    UNIQUE (plan_id, seq_no)
);
CREATE INDEX ix_schedule_due ON installment_schedule(due_date);

CREATE TABLE payment_accounts (
    id                  TEXT PRIMARY KEY,
    method              TEXT NOT NULL CHECK (method IN ('bank','jazzcash','easypaisa')),
    account_title       TEXT NOT NULL,
    account_number      TEXT NOT NULL,
    bank_name           TEXT,
    branch_id           TEXT REFERENCES branches(id),
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE payments (
    id                  TEXT PRIMARY KEY,
    receipt_no          TEXT NOT NULL UNIQUE,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    customer_id         TEXT REFERENCES customers(id),
    sale_id             TEXT REFERENCES sales(id),
    plan_id             TEXT REFERENCES installment_plans(id),
    purpose             TEXT NOT NULL CHECK (purpose IN ('cash_sale','advance','installment','credit','late_fee','early_settlement','bank_installment_settlement')),
    method              TEXT NOT NULL CHECK (method IN ('cash','bank','jazzcash','easypaisa','bank_card')),
    amount              INTEGER NOT NULL CHECK (amount > 0),
    payment_account_id  TEXT REFERENCES payment_accounts(id),
    transaction_ref     TEXT,
    payer_name          TEXT,
    payer_number        TEXT,
    needs_verification  INTEGER NOT NULL DEFAULT 0,
    received_by         TEXT NOT NULL REFERENCES users(id),
    collected_by        TEXT REFERENCES users(id),
    received_at         TEXT NOT NULL,
    notes               TEXT,
    is_opening_balance  INTEGER NOT NULL DEFAULT 0,
    import_batch_id     TEXT REFERENCES import_batches(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    CHECK (method = 'cash' OR transaction_ref IS NOT NULL)
);
CREATE INDEX ix_payments_customer ON payments(customer_id);
CREATE INDEX ix_payments_sale ON payments(sale_id);

CREATE TABLE payment_verifications (
    id                  TEXT PRIMARY KEY,
    payment_id          TEXT NOT NULL REFERENCES payments(id),
    decision            TEXT NOT NULL CHECK (decision IN ('verified','rejected')),
    reason              TEXT,
    decided_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    decided_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_payver_payment ON payment_verifications(payment_id);

CREATE TABLE balance_adjustments (
    id                  TEXT PRIMARY KEY,
    customer_id         TEXT NOT NULL REFERENCES customers(id),
    sale_id             TEXT REFERENCES sales(id),
    plan_id             TEXT REFERENCES installment_plans(id),
    adjustment_type     TEXT NOT NULL CHECK (adjustment_type IN ('late_fee_waiver','discount','early_settlement_discount','write_off','manual_charge','opening_balance')),
    amount              INTEGER NOT NULL,
    reason              TEXT NOT NULL,
    approved_by         TEXT NOT NULL REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    CHECK (amount <> 0)
);
CREATE INDEX ix_adj_customer ON balance_adjustments(customer_id);

CREATE TABLE sale_returns (
    id                  TEXT PRIMARY KEY,
    return_no           TEXT NOT NULL UNIQUE,
    sale_id             TEXT NOT NULL REFERENCES sales(id),
    return_date         TEXT NOT NULL,
    reason              TEXT NOT NULL,
    refund_amount       INTEGER NOT NULL DEFAULT 0,
    refund_method       TEXT CHECK (refund_method IN ('cash','bank','jazzcash','easypaisa','adjust_balance')),
    approved_by         TEXT NOT NULL REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);

CREATE TABLE sale_return_items (
    id                  TEXT PRIMARY KEY,
    return_id           TEXT NOT NULL REFERENCES sale_returns(id),
    sale_item_id        TEXT NOT NULL REFERENCES sale_items(id),
    quantity            INTEGER NOT NULL CHECK (quantity > 0),
    condition           TEXT NOT NULL DEFAULT 'good' CHECK (condition IN ('good','damaged'))
);

CREATE TABLE repossessions (
    id                  TEXT PRIMARY KEY,
    sale_id             TEXT NOT NULL REFERENCES sales(id),
    plan_id             TEXT REFERENCES installment_plans(id),
    stock_unit_id       TEXT REFERENCES stock_units(id),
    repossessed_on      TEXT NOT NULL,
    condition_notes     TEXT,
    assessed_value      INTEGER NOT NULL,
    total_paid_so_far   INTEGER NOT NULL,
    outcome             TEXT NOT NULL CHECK (outcome IN ('balance_written_off','customer_still_owes','refund_to_customer','settled')),
    outcome_amount      INTEGER NOT NULL DEFAULT 0,
    approved_by         TEXT NOT NULL REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);

CREATE TABLE reversals (
    id                  TEXT PRIMARY KEY,
    ref_type            TEXT NOT NULL CHECK (ref_type IN ('sale','payment','purchase','stock_movement','balance_adjustment','supplier_payment','sale_return')),
    ref_id              TEXT NOT NULL,
    reason              TEXT NOT NULL,
    approved_by         TEXT NOT NULL REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    UNIQUE (ref_type, ref_id)
);

CREATE TABLE supplier_payments (
    id                  TEXT PRIMARY KEY,
    payment_no          TEXT NOT NULL UNIQUE,
    supplier_id         TEXT NOT NULL REFERENCES suppliers(id),
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    amount              INTEGER NOT NULL CHECK (amount > 0),
    method              TEXT NOT NULL CHECK (method IN ('cash','bank','cheque','other')),
    reference           TEXT,
    paid_on             TEXT NOT NULL,
    notes               TEXT,
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);

CREATE TABLE day_closings (
    id                  TEXT PRIMARY KEY,
    closing_no          TEXT NOT NULL UNIQUE,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    business_date       TEXT NOT NULL,
    opening_cash        INTEGER NOT NULL DEFAULT 0,
    system_cash_in      INTEGER NOT NULL,
    system_cash_out     INTEGER NOT NULL,
    counted_cash        INTEGER NOT NULL,
    difference          INTEGER NOT NULL,
    explanation         TEXT,
    closed_by           TEXT NOT NULL REFERENCES users(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    UNIQUE (device_id, business_date)
);

CREATE TABLE audit_log (
    id                  TEXT PRIMARY KEY,
    table_name          TEXT NOT NULL,
    record_id           TEXT NOT NULL,
    action              TEXT NOT NULL CHECK (action IN ('insert','update','soft_delete','login','logout','setting_change','export')),
    old_values          TEXT,
    new_values          TEXT,
    user_id             TEXT REFERENCES users(id),
    device_id           TEXT REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_audit_record ON audit_log(table_name, record_id);

CREATE TABLE sync_conflicts (
    id                  TEXT PRIMARY KEY,
    conflict_type       TEXT NOT NULL CHECK (conflict_type IN ('unit_sold_twice','duplicate_transaction_ref','duplicate_customer_cnic','overpayment','credit_limit_exceeded','negative_stock','clock_skew','master_data_edit')),
    table_name          TEXT NOT NULL,
    record_ids          TEXT NOT NULL,
    details             TEXT,
    status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','ignored')),
    resolution_notes    TEXT,
    resolved_by         TEXT REFERENCES users(id),
    resolved_at         TEXT,
    detected_at         TEXT NOT NULL
);

-- Views
CREATE VIEW v_reversed AS
SELECT ref_type, ref_id FROM reversals;

CREATE VIEW v_effective_payments AS
SELECT p.*
FROM payments p
WHERE NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='payment' AND r.ref_id=p.id)
  AND (
        p.needs_verification = 0
     OR (SELECT v.decision FROM payment_verifications v
          WHERE v.payment_id = p.id
          ORDER BY v.decided_at DESC LIMIT 1) = 'verified'
  );

CREATE VIEW v_pending_payments AS
SELECT p.*
FROM payments p
WHERE p.needs_verification = 1
  AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='payment' AND r.ref_id=p.id)
  AND NOT EXISTS (SELECT 1 FROM payment_verifications v WHERE v.payment_id = p.id);

CREATE VIEW v_stock_on_hand AS
SELECT m.branch_id, m.product_id, SUM(m.qty_change) AS qty_on_hand
FROM stock_movements m
WHERE NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='stock_movement' AND r.ref_id=m.id)
GROUP BY m.branch_id, m.product_id;

CREATE VIEW v_customer_balance AS
SELECT c.id AS customer_id,
       COALESCE((SELECT SUM(s.total_payable) FROM sales s
                  WHERE s.customer_id = c.id AND s.sale_type IN ('credit','installment')
                    AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='sale' AND r.ref_id=s.id)), 0)
     + COALESCE((SELECT SUM(a.amount) FROM balance_adjustments a
                  WHERE a.customer_id = c.id
                    AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='balance_adjustment' AND r.ref_id=a.id)), 0)
     - COALESCE((SELECT SUM(p.amount) FROM v_effective_payments p
                  WHERE p.customer_id = c.id AND p.purpose NOT IN ('cash_sale','bank_installment_settlement')), 0)
       AS balance
FROM customers c;

CREATE VIEW v_plan_balance AS
SELECT ip.id AS plan_id, ip.sale_id, ip.status,
       (SELECT SUM(amount_due) FROM installment_schedule s WHERE s.plan_id = ip.id) AS total_scheduled,
       COALESCE((SELECT SUM(p.amount) FROM v_effective_payments p
                  WHERE p.plan_id = ip.id AND p.purpose IN ('installment','early_settlement')), 0) AS total_paid
FROM installment_plans ip;
