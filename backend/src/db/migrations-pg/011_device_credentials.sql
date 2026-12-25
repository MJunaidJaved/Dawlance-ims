-- Shop PCs that sync with the website prove who they are with a per-device token (only its hash is stored).
-- Same table the stand-alone cloud server uses, so either can be used against the same database.
CREATE TABLE IF NOT EXISTS device_credentials (
    device_id   TEXT PRIMARY KEY REFERENCES devices(id),
    token_hash  TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS ix_device_credentials_hash ON device_credentials(token_hash);
