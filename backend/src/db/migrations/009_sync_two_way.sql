-- Two-way sync bookkeeping.
--  * sync_outbox gains a status and a retry time, so a record the cloud refuses is parked and a failing
--    record backs off instead of blocking the queue forever.
--  * sync_control.applying is set while pulled rows are being written, so the outbox triggers do not echo
--    them straight back to the cloud.
--  * sync_parked holds pulled rows that could not be applied yet (a parent has not arrived); they are retried.
--  * ux_payments_txn is dropped: two devices recording the same bank reference must both be kept and flagged
--    as a conflict, never silently lost. PaymentService still refuses a duplicate on the same PC.
ALTER TABLE sync_outbox ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','dead'));
ALTER TABLE sync_outbox ADD COLUMN next_attempt_at TEXT;
CREATE INDEX ix_outbox_ready ON sync_outbox(status, next_attempt_at, seq);

CREATE TABLE sync_control (
    id        INTEGER PRIMARY KEY CHECK (id = 1),
    applying  INTEGER NOT NULL DEFAULT 0
);
INSERT INTO sync_control (id, applying) VALUES (1, 0);

CREATE TABLE sync_parked (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name  TEXT NOT NULL,
    record_id   TEXT NOT NULL,
    operation   TEXT NOT NULL,
    payload     TEXT NOT NULL,
    error       TEXT,
    attempts    INTEGER NOT NULL DEFAULT 0,
    parked_at   TEXT NOT NULL,
    UNIQUE (table_name, record_id)
);

DROP INDEX IF EXISTS ux_payments_txn;
