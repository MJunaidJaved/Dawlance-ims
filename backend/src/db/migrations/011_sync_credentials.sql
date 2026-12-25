-- Which website (cloud) this PC syncs with and the token that proves it. One row, local to this PC, never synced.
CREATE TABLE sync_credentials (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    site_url      TEXT NOT NULL,
    device_id     TEXT NOT NULL,
    device_token  TEXT NOT NULL,
    connected_at  TEXT NOT NULL
);
