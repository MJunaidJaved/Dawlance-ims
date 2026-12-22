-- =====================================================================
--  Dawlance Franchise - Inventory, Credit & Installment System
--  Database schema v1
--
--  Target: SQLite on every computer (offline) + PostgreSQL in the cloud.
--  The SQL is kept portable so the same schema runs on both.
--
--  CONVENTIONS (apply to every table)
--  ---------------------------------------------------------------
--  * id            TEXT  UUIDv7 generated on the device (never 1,2,3
--                        counters - two offline PCs would collide).
--  * Money         INTEGER in PAISA (Rs 1 = 100). Never REAL/float.
--  * Percentages   INTEGER in basis points (12.5% = 1250).
--  * Dates         TEXT ISO-8601  ('2026-12-10' / '2026-12-10T14:30:00+05:00').
--  * created_at    device clock time; server_received_at = cloud clock
--                  at sync (used to detect wrong PC clocks).
--  * device_id     which registered PC created the row.
--  * Money/stock tables are APPEND-ONLY: no UPDATE, no DELETE.
--    Mistakes are fixed with a row in `reversals`.
--    Balances, paid status and stock counts are DERIVED, not stored.
--  * Master tables (customers, products...) may be updated; they carry
--    updated_at + updated_by, and changes go to audit_log.
--    "Delete" = set deleted_at (soft delete).
--  * Flags are INTEGER 0/1.
--  * JSON columns are TEXT holding JSON.
-- =====================================================================


-- =====================================================================
-- 1. ORGANISATION, DEVICES, USERS
-- =====================================================================

CREATE TABLE company (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    phone               TEXT,
    address             TEXT,
    receipt_footer      TEXT,                     -- printed on 80mm receipts
    multi_branch        INTEGER NOT NULL DEFAULT 0,
    currency            TEXT NOT NULL DEFAULT 'PKR',
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE branches (
    id                  TEXT PRIMARY KEY,
    code                TEXT NOT NULL UNIQUE,     -- 'B1' -> used in receipt numbers
    name                TEXT NOT NULL,
    phone               TEXT,
    address             TEXT,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

-- Every computer that runs the app. Registered once while online.
CREATE TABLE devices (
    id                  TEXT PRIMARY KEY,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    code                TEXT NOT NULL,            -- 'PC3' -> receipt no B1-PC3-000045
    name                TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active','revoked')),
    max_offline_hours   INTEGER NOT NULL DEFAULT 72,  -- lock if not synced longer
    last_sync_at        TEXT,
    registered_by       TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (branch_id, code)
);

CREATE TABLE roles (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL UNIQUE,     -- Owner, Salesperson, Recovery Officer, Accountant
    permissions         TEXT NOT NULL,            -- JSON array: ["sale.create","payment.verify",...]
    is_system           INTEGER NOT NULL DEFAULT 0,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE users (
    id                  TEXT PRIMARY KEY,
    full_name           TEXT NOT NULL,
    username            TEXT NOT NULL UNIQUE,
    password_hash       TEXT NOT NULL,            -- argon2/bcrypt, cached for offline login
    phone               TEXT,
    role_id             TEXT NOT NULL REFERENCES roles(id),
    all_branches        INTEGER NOT NULL DEFAULT 0,   -- owner sees everything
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

-- Per-device counters. Only that device writes its own rows -> no conflicts.
CREATE TABLE document_sequences (
    device_id           TEXT NOT NULL REFERENCES devices(id),
    doc_type            TEXT NOT NULL
                        CHECK (doc_type IN ('sale','receipt','purchase','transfer',
                                            'return','supplier_payment','closing')),
    next_number         INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (device_id, doc_type)
);

-- Layered settings: company -> branch -> category -> product (most specific wins).
CREATE TABLE settings (
    id                  TEXT PRIMARY KEY,
    scope_type          TEXT NOT NULL
                        CHECK (scope_type IN ('company','branch','category','product')),
    scope_id            TEXT,                     -- NULL for company scope
    key                 TEXT NOT NULL,            -- e.g. 'payment.allocation_order'
    value               TEXT NOT NULL,            -- JSON value
    updated_by          TEXT REFERENCES users(id),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (scope_type, scope_id, key)
);


-- Excel imports of existing data (defined early: other tables reference it).
CREATE TABLE import_batches (
    id                  TEXT PRIMARY KEY,
    import_type         TEXT NOT NULL
                        CHECK (import_type IN ('products','opening_stock','customers','guarantors',
                                               'running_installments','credit_balances','suppliers')),
    file_name           TEXT NOT NULL,
    total_rows          INTEGER NOT NULL,
    imported_rows       INTEGER NOT NULL DEFAULT 0,
    error_rows          INTEGER NOT NULL DEFAULT 0,
    errors              TEXT,                     -- JSON list of row errors
    status              TEXT NOT NULL CHECK (status IN ('validated','imported','failed','rolled_back')),
    imported_by         TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);


-- =====================================================================
-- 2. PRODUCTS & SUPPLIERS
-- =====================================================================

CREATE TABLE categories (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL UNIQUE,     -- Refrigerator, AC, Washing Machine...
    parent_id           TEXT REFERENCES categories(id),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE products (
    id                  TEXT PRIMARY KEY,
    category_id         TEXT NOT NULL REFERENCES categories(id),
    brand               TEXT NOT NULL DEFAULT 'Dawlance',
    model_code          TEXT NOT NULL UNIQUE,     -- e.g. 9178 LF
    name                TEXT NOT NULL,
    is_serialized       INTEGER NOT NULL DEFAULT 1,   -- fridges/ACs = 1, small items = 0
    cost_price          INTEGER NOT NULL DEFAULT 0,   -- paisa, last purchase cost
    cash_price          INTEGER NOT NULL,             -- paisa
    min_cash_price      INTEGER,                      -- lowest a salesperson may sell at
    reorder_level       INTEGER NOT NULL DEFAULT 0,
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);

CREATE TABLE suppliers (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,            -- Dawlance / distributor
    phone               TEXT,
    address             TEXT,
    opening_balance     INTEGER NOT NULL DEFAULT 0,   -- what shop owed at go-live
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    deleted_at          TEXT
);


-- =====================================================================
-- 3. INVENTORY  (append-only movements, serial units)
-- =====================================================================

CREATE TABLE purchases (
    id                  TEXT PRIMARY KEY,
    purchase_no         TEXT NOT NULL UNIQUE,     -- B1-PC1-P000012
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

-- One row per physical serial-numbered unit.
-- current_branch_id / status are a CACHE rebuilt from stock_movements.
CREATE TABLE stock_units (
    id                  TEXT PRIMARY KEY,
    product_id          TEXT NOT NULL REFERENCES products(id),
    serial_no           TEXT NOT NULL,
    purchase_item_id    TEXT REFERENCES purchase_items(id),
    unit_cost           INTEGER NOT NULL,
    current_branch_id   TEXT REFERENCES branches(id),
    status              TEXT NOT NULL DEFAULT 'in_stock'
                        CHECK (status IN ('in_stock','sold','in_transit','returned_to_supplier',
                                          'damaged','repossessed')),
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (product_id, serial_no)
);

-- THE source of truth for stock. Stock on hand = SUM(qty_change).
CREATE TABLE stock_movements (
    id                  TEXT PRIMARY KEY,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    stock_unit_id       TEXT REFERENCES stock_units(id),   -- NULL for non-serialized
    qty_change          INTEGER NOT NULL CHECK (qty_change <> 0),
    movement_type       TEXT NOT NULL
                        CHECK (movement_type IN ('opening','purchase','sale','sale_return',
                                                 'transfer_out','transfer_in','repossession',
                                                 'damage','adjustment','return_to_supplier',
                                                 'reversal')),
    ref_type            TEXT,                     -- 'sale','purchase','transfer',...
    ref_id              TEXT,
    unit_cost           INTEGER,
    reason              TEXT,                     -- required for adjustment/damage
    approved_by         TEXT REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_stock_mov_branch_product ON stock_movements(branch_id, product_id);
CREATE INDEX ix_stock_mov_unit ON stock_movements(stock_unit_id);

-- Transfers need internet (both branches must see them).
CREATE TABLE stock_transfers (
    id                  TEXT PRIMARY KEY,
    transfer_no         TEXT NOT NULL UNIQUE,
    from_branch_id      TEXT NOT NULL REFERENCES branches(id),
    to_branch_id        TEXT NOT NULL REFERENCES branches(id),
    sent_at             TEXT NOT NULL,
    sent_by             TEXT NOT NULL REFERENCES users(id),
    received_at         TEXT,
    received_by         TEXT REFERENCES users(id),
    status              TEXT NOT NULL DEFAULT 'in_transit'
                        CHECK (status IN ('in_transit','received','cancelled')),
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


-- =====================================================================
-- 4. CUSTOMERS, GUARANTORS, DOCUMENTS
-- =====================================================================

CREATE TABLE customers (
    id                  TEXT PRIMARY KEY,
    customer_code       TEXT NOT NULL UNIQUE,     -- device-prefixed, e.g. B1-PC2-C000310
    full_name           TEXT NOT NULL,
    father_or_husband   TEXT,
    cnic                TEXT,                     -- not UNIQUE: offline duplicates are flagged, not blocked
    phone               TEXT NOT NULL,
    phone_alt           TEXT,
    address             TEXT,
    work_address        TEXT,
    occupation          TEXT,
    monthly_income      INTEGER,
    credit_limit        INTEGER,                  -- NULL = use settings default
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active','blacklisted','inactive')),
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

-- A guarantor is a person; can optionally also be an existing customer.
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

-- Files: CNIC copies, photos, cheques, payment screenshots...
CREATE TABLE attachments (
    id                  TEXT PRIMARY KEY,
    owner_type          TEXT NOT NULL
                        CHECK (owner_type IN ('customer','guarantor','sale','payment',
                                              'repossession','purchase')),
    owner_id            TEXT NOT NULL,
    doc_type            TEXT NOT NULL,            -- cnic_front, cnic_back, photo, cheque, screenshot...
    file_name           TEXT NOT NULL,
    local_path          TEXT,
    cloud_url           TEXT,                     -- filled once uploaded
    sha256              TEXT,
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_attach_owner ON attachments(owner_type, owner_id);


-- =====================================================================
-- 5. PLAN TEMPLATES  (operator-defined rules)
-- =====================================================================

CREATE TABLE plan_templates (
    id                      TEXT PRIMARY KEY,
    name                    TEXT NOT NULL,        -- '12 Months Standard'
    sale_type               TEXT NOT NULL CHECK (sale_type IN ('installment','credit')),

    -- pricing
    pricing_method          TEXT NOT NULL DEFAULT 'none'
                            CHECK (pricing_method IN ('none','fixed_price','markup_total_pct',
                                                      'markup_monthly_pct','markup_fixed_amount')),
    markup_value            INTEGER NOT NULL DEFAULT 0,  -- bps or paisa depending on method
    markup_on               TEXT NOT NULL DEFAULT 'after_advance'
                            CHECK (markup_on IN ('full_price','after_advance')),

    -- schedule
    installments_count      INTEGER,              -- NULL for credit
    frequency               TEXT NOT NULL DEFAULT 'monthly'
                            CHECK (frequency IN ('weekly','monthly')),
    rounding_unit           INTEGER NOT NULL DEFAULT 10000,  -- paisa; 10000 = round to Rs 100
    rounding_remainder_to   TEXT NOT NULL DEFAULT 'last'
                            CHECK (rounding_remainder_to IN ('first','last')),

    -- advance
    advance_type            TEXT NOT NULL DEFAULT 'none'
                            CHECK (advance_type IN ('none','percent','fixed')),
    advance_value           INTEGER NOT NULL DEFAULT 0,
    advance_is_minimum      INTEGER NOT NULL DEFAULT 1,   -- customer may pay more

    -- guarantors & documents (0 = no guarantor needed)
    guarantors_required     INTEGER NOT NULL DEFAULT 0 CHECK (guarantors_required >= 0),
    required_documents      TEXT NOT NULL DEFAULT '[]',   -- JSON: ["cnic_front","photo"]

    -- late fee
    late_fee_type           TEXT NOT NULL DEFAULT 'none'
                            CHECK (late_fee_type IN ('none','fixed_once','fixed_per_day',
                                                     'pct_once','pct_per_month')),
    late_fee_value          INTEGER NOT NULL DEFAULT 0,
    late_fee_max            INTEGER,              -- cap per installment, paisa
    grace_days              INTEGER NOT NULL DEFAULT 0,

    -- default & early settlement
    default_after_missed    INTEGER,              -- NULL = never auto-flag
    early_settle_type       TEXT NOT NULL DEFAULT 'none'
                            CHECK (early_settle_type IN ('none','percent_of_remaining_markup',
                                                         'fixed')),
    early_settle_value      INTEGER NOT NULL DEFAULT 0,

    -- credit sales
    credit_days             INTEGER,              -- expected payback window for udhaar

    -- control
    salesperson_can_edit    INTEGER NOT NULL DEFAULT 0,
    is_active               INTEGER NOT NULL DEFAULT 1,
    created_by              TEXT NOT NULL REFERENCES users(id),
    created_at              TEXT NOT NULL,
    updated_at              TEXT NOT NULL,
    deleted_at              TEXT
);

-- Where a template can be used (no rows = everywhere).
CREATE TABLE plan_template_scopes (
    plan_template_id    TEXT NOT NULL REFERENCES plan_templates(id),
    scope_type          TEXT NOT NULL CHECK (scope_type IN ('branch','category','product')),
    scope_id            TEXT NOT NULL,
    PRIMARY KEY (plan_template_id, scope_type, scope_id)
);

-- For pricing_method = 'fixed_price': the installment price per product.
CREATE TABLE product_plan_prices (
    id                  TEXT PRIMARY KEY,
    plan_template_id    TEXT NOT NULL REFERENCES plan_templates(id),
    product_id          TEXT NOT NULL REFERENCES products(id),
    installment_price   INTEGER NOT NULL,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (plan_template_id, product_id)
);


-- =====================================================================
-- 6. SALES
-- =====================================================================

CREATE TABLE sales (
    id                  TEXT PRIMARY KEY,
    sale_no             TEXT NOT NULL UNIQUE,     -- B1-PC3-S000045
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    customer_id         TEXT REFERENCES customers(id),   -- NULL allowed only for cash
    sale_type           TEXT NOT NULL
                        CHECK (sale_type IN ('cash','credit','installment','bank_installment')),
    sale_date           TEXT NOT NULL,
    salesperson_id      TEXT NOT NULL REFERENCES users(id),

    subtotal_cash_price INTEGER NOT NULL,         -- sum of items at cash price
    discount_amount     INTEGER NOT NULL DEFAULT 0,
    discount_approved_by TEXT REFERENCES users(id),
    markup_amount       INTEGER NOT NULL DEFAULT 0,
    total_payable       INTEGER NOT NULL,         -- what customer owes in total

    -- bank_installment: bank pays shop, minus fee
    bank_name           TEXT,
    bank_fee_amount     INTEGER NOT NULL DEFAULT 0,

    plan_template_id    TEXT REFERENCES plan_templates(id),
    is_opening_balance  INTEGER NOT NULL DEFAULT 0,   -- imported running account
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
    stock_unit_id       TEXT REFERENCES stock_units(id),  -- required if product serialized (app rule)
    quantity            INTEGER NOT NULL CHECK (quantity > 0),
    unit_cash_price     INTEGER NOT NULL,
    unit_sale_price     INTEGER NOT NULL,         -- cash price or installment price used
    unit_cost           INTEGER NOT NULL,         -- for profit reports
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


-- =====================================================================
-- 7. INSTALLMENT PLANS  (terms LOCKED at sale time)
-- =====================================================================

-- One sale can have several plans over time (restructure closes old, opens new).
CREATE TABLE installment_plans (
    id                  TEXT PRIMARY KEY,
    sale_id             TEXT NOT NULL REFERENCES sales(id),
    version             INTEGER NOT NULL DEFAULT 1,
    parent_plan_id      TEXT REFERENCES installment_plans(id),   -- set on restructure
    status              TEXT NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active','completed','restructured','defaulted',
                                          'repossessed','cancelled')),
    start_date          TEXT NOT NULL,
    financed_amount     INTEGER NOT NULL,         -- total to be paid through schedule
    advance_amount      INTEGER NOT NULL DEFAULT 0,
    installments_count  INTEGER NOT NULL CHECK (installments_count > 0),
    frequency           TEXT NOT NULL CHECK (frequency IN ('weekly','monthly')),
    installment_amount  INTEGER NOT NULL,         -- regular amount (last may differ)

    -- full copy of every rule at the moment of sale; settings changes never touch it
    terms_snapshot      TEXT NOT NULL,            -- JSON (pricing, late fee, grace, default, early settle...)

    restructure_reason  TEXT,
    approved_by         TEXT REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    UNIQUE (sale_id, version)
);

-- Created once with the plan, never edited. Paid / overdue status is DERIVED.
CREATE TABLE installment_schedule (
    id                  TEXT PRIMARY KEY,
    plan_id             TEXT NOT NULL REFERENCES installment_plans(id),
    seq_no              INTEGER NOT NULL,         -- 1..N
    due_date            TEXT NOT NULL,
    amount_due          INTEGER NOT NULL CHECK (amount_due > 0),
    UNIQUE (plan_id, seq_no)
);
CREATE INDEX ix_schedule_due ON installment_schedule(due_date);


-- =====================================================================
-- 8. PAYMENTS  (append-only; online ones need verification)
-- =====================================================================

-- Shop's own receiving accounts for online payments.
CREATE TABLE payment_accounts (
    id                  TEXT PRIMARY KEY,
    method              TEXT NOT NULL CHECK (method IN ('bank','jazzcash','easypaisa')),
    account_title       TEXT NOT NULL,
    account_number      TEXT NOT NULL,
    bank_name           TEXT,
    branch_id           TEXT REFERENCES branches(id),   -- NULL = all branches
    is_active           INTEGER NOT NULL DEFAULT 1,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);

CREATE TABLE payments (
    id                  TEXT PRIMARY KEY,
    receipt_no          TEXT NOT NULL UNIQUE,     -- B1-PC3-R000245
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    customer_id         TEXT REFERENCES customers(id),
    sale_id             TEXT REFERENCES sales(id),       -- NULL = general credit-account payment
    plan_id             TEXT REFERENCES installment_plans(id),
    purpose             TEXT NOT NULL
                        CHECK (purpose IN ('cash_sale','advance','installment','credit',
                                           'late_fee','early_settlement','bank_installment_settlement')),
    method              TEXT NOT NULL
                        CHECK (method IN ('cash','bank','jazzcash','easypaisa','bank_card')),
    amount              INTEGER NOT NULL CHECK (amount > 0),

    -- online payment details
    payment_account_id  TEXT REFERENCES payment_accounts(id),
    transaction_ref     TEXT,                     -- bank / wallet TID
    payer_name          TEXT,
    payer_number        TEXT,
    needs_verification  INTEGER NOT NULL DEFAULT 0,   -- 1 for every non-cash method

    received_by         TEXT NOT NULL REFERENCES users(id),
    collected_by        TEXT REFERENCES users(id),     -- recovery officer if collected outside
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
-- Same TID cannot be used twice (offline duplicates caught at sync -> sync_conflicts).
CREATE UNIQUE INDEX ux_payments_txn ON payments(method, transaction_ref)
    WHERE transaction_ref IS NOT NULL;

-- Append-only verification log. Latest row per payment = current status.
-- A payment with needs_verification = 1 counts toward balance ONLY when latest decision = 'verified'.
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


-- =====================================================================
-- 9. ADJUSTMENTS, RETURNS, REPOSSESSIONS, REVERSALS
-- =====================================================================

-- Anything that changes what a customer owes, other than sales & payments.
CREATE TABLE balance_adjustments (
    id                  TEXT PRIMARY KEY,
    customer_id         TEXT NOT NULL REFERENCES customers(id),
    sale_id             TEXT REFERENCES sales(id),
    plan_id             TEXT REFERENCES installment_plans(id),
    adjustment_type     TEXT NOT NULL
                        CHECK (adjustment_type IN ('late_fee_waiver','discount','early_settlement_discount',
                                                   'write_off','manual_charge','opening_balance')),
    amount              INTEGER NOT NULL,         -- + increases what customer owes, - reduces it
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
    assessed_value      INTEGER NOT NULL,         -- what the unit is worth now
    total_paid_so_far   INTEGER NOT NULL,         -- snapshot for record
    outcome             TEXT NOT NULL
                        CHECK (outcome IN ('balance_written_off','customer_still_owes',
                                           'refund_to_customer','settled')),
    outcome_amount      INTEGER NOT NULL DEFAULT 0,
    approved_by         TEXT NOT NULL REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);

-- The ONLY way to undo a sale/payment/purchase/movement/adjustment.
-- Reports exclude any record that has a reversal.
CREATE TABLE reversals (
    id                  TEXT PRIMARY KEY,
    ref_type            TEXT NOT NULL
                        CHECK (ref_type IN ('sale','payment','purchase','stock_movement',
                                            'balance_adjustment','supplier_payment','sale_return')),
    ref_id              TEXT NOT NULL,
    reason              TEXT NOT NULL,
    approved_by         TEXT NOT NULL REFERENCES users(id),
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    UNIQUE (ref_type, ref_id)
);


-- =====================================================================
-- 10. SUPPLIER PAYABLES & CASH CLOSING
-- =====================================================================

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

-- End-of-day cash count per device.
CREATE TABLE day_closings (
    id                  TEXT PRIMARY KEY,
    closing_no          TEXT NOT NULL UNIQUE,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    business_date       TEXT NOT NULL,
    opening_cash        INTEGER NOT NULL DEFAULT 0,
    system_cash_in      INTEGER NOT NULL,         -- computed at closing
    system_cash_out     INTEGER NOT NULL,
    counted_cash        INTEGER NOT NULL,
    difference          INTEGER NOT NULL,         -- counted - expected
    explanation         TEXT,
    closed_by           TEXT NOT NULL REFERENCES users(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    UNIQUE (device_id, business_date)
);


-- =====================================================================
-- 11. AUDIT, IMPORT, SYNC
-- =====================================================================

CREATE TABLE audit_log (
    id                  TEXT PRIMARY KEY,
    table_name          TEXT NOT NULL,
    record_id           TEXT NOT NULL,
    action              TEXT NOT NULL CHECK (action IN ('insert','update','soft_delete','login',
                                                        'logout','setting_change','export')),
    old_values          TEXT,                     -- JSON
    new_values          TEXT,                     -- JSON
    user_id             TEXT REFERENCES users(id),
    device_id           TEXT REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT
);
CREATE INDEX ix_audit_record ON audit_log(table_name, record_id);


-- Local outbox on each PC: rows waiting to go to the cloud.
CREATE TABLE sync_outbox (
    seq                 INTEGER PRIMARY KEY,      -- local only, never synced
    table_name          TEXT NOT NULL,
    record_id           TEXT NOT NULL,
    operation           TEXT NOT NULL CHECK (operation IN ('insert','update')),
    payload             TEXT NOT NULL,            -- JSON of the row
    created_at          TEXT NOT NULL,
    attempts            INTEGER NOT NULL DEFAULT 0,
    last_error          TEXT
);

-- Where each PC is in the cloud's change stream.
CREATE TABLE sync_state (
    device_id           TEXT PRIMARY KEY REFERENCES devices(id),
    last_pull_cursor    TEXT,                     -- cloud change id / timestamp
    last_push_at        TEXT,
    last_pull_at        TEXT
);

-- Problems found when merging offline work. Owner resolves; nothing is auto-deleted.
CREATE TABLE sync_conflicts (
    id                  TEXT PRIMARY KEY,
    conflict_type       TEXT NOT NULL
                        CHECK (conflict_type IN ('unit_sold_twice','duplicate_transaction_ref',
                                                 'duplicate_customer_cnic','overpayment',
                                                 'credit_limit_exceeded','negative_stock',
                                                 'clock_skew','master_data_edit')),
    table_name          TEXT NOT NULL,
    record_ids          TEXT NOT NULL,            -- JSON array of involved rows
    details             TEXT,                     -- JSON
    status              TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','ignored')),
    resolution_notes    TEXT,
    resolved_by         TEXT REFERENCES users(id),
    resolved_at         TEXT,
    detected_at         TEXT NOT NULL
);


-- =====================================================================
-- 12. DERIVED VIEWS  (balances & stock are calculated, never stored)
-- =====================================================================

-- Records that have been reversed
CREATE VIEW v_reversed AS
SELECT ref_type, ref_id FROM reversals;

-- Payments that actually count: cash, or online with latest decision = verified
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

-- Online payments waiting for a verifier
CREATE VIEW v_pending_payments AS
SELECT p.*
FROM payments p
WHERE p.needs_verification = 1
  AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='payment' AND r.ref_id=p.id)
  AND NOT EXISTS (SELECT 1 FROM payment_verifications v WHERE v.payment_id = p.id);

-- Stock on hand per branch & product
CREATE VIEW v_stock_on_hand AS
SELECT m.branch_id, m.product_id, SUM(m.qty_change) AS qty_on_hand
FROM stock_movements m
WHERE NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type='stock_movement' AND r.ref_id=m.id)
GROUP BY m.branch_id, m.product_id;

-- What each customer owes (credit + installment, all branches)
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

-- Per-plan totals (schedule status per installment is computed in app code:
-- effective payments are applied oldest-due-first, so it is deterministic on every PC)
CREATE VIEW v_plan_balance AS
SELECT ip.id AS plan_id, ip.sale_id, ip.status,
       (SELECT SUM(amount_due) FROM installment_schedule s WHERE s.plan_id = ip.id) AS total_scheduled,
       COALESCE((SELECT SUM(p.amount) FROM v_effective_payments p
                  WHERE p.plan_id = ip.id AND p.purpose IN ('installment','early_settlement')), 0) AS total_paid
FROM installment_plans ip;