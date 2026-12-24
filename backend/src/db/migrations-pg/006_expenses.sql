-- Shop running costs (rent, electricity, salaries...). Net profit = gross profit - expenses.
-- A mistaken entry is voided (never deleted) so the history stays auditable.
CREATE TABLE expenses (
    id                  TEXT PRIMARY KEY,
    branch_id           TEXT NOT NULL REFERENCES branches(id),
    expense_date        TEXT NOT NULL,
    category            TEXT NOT NULL,
    description         TEXT,
    amount              INTEGER NOT NULL CHECK (amount > 0),   -- paisa
    paid_from_cash      INTEGER NOT NULL DEFAULT 1,
    created_by          TEXT NOT NULL REFERENCES users(id),
    device_id           TEXT NOT NULL REFERENCES devices(id),
    created_at          TEXT NOT NULL,
    server_received_at  TEXT,
    voided_at           TEXT,
    voided_by           TEXT REFERENCES users(id),
    void_reason         TEXT
);
CREATE INDEX ix_expenses_branch_date ON expenses(branch_id, expense_date);
