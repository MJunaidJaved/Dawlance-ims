-- =====================================================================
--  004: Dawlance catalog (read-only master data) + link to inventory products
--
--  * Catalog tables are seeded identically on every device from the bundled
--    catalog.clean.json. They are NOT synced.
--  * ids are deterministic (catalog_products.id = Dawlance slug) so every
--    device and the cloud agree without exchanging rows.
--  * Money in PAISA. NULL list_price = Dawlance shows no price for the model.
-- =====================================================================

CREATE TABLE catalog_products (
    id                  TEXT PRIMARY KEY,         -- Dawlance slug (unique per colour variant)
    name                TEXT NOT NULL,
    model_code          TEXT,                     -- shared by colour variants
    brand               TEXT NOT NULL DEFAULT 'Dawlance',
    family              TEXT NOT NULL,            -- fridge | washer | tv | ac | kitchen | other
    category_id         TEXT NOT NULL REFERENCES categories(id),
    colour              TEXT,
    list_price          INTEGER,                  -- paisa, Dawlance list price (reference only)
    original_price      INTEGER,                  -- paisa, pre-discount price if higher
    attrs               TEXT NOT NULL DEFAULT '{}',   -- JSON: searchable attributes
    specs               TEXT NOT NULL DEFAULT '[]',   -- JSON: [{section, items:[{label,value}]}]
    warranty            TEXT,                     -- JSON
    thumbnail_url       TEXT,                     -- Cloudinary; NULL => show placeholder
    thumbnail_local     TEXT,                     -- relative path under data/catalog
    source_url          TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL
);
CREATE INDEX ix_catalog_category ON catalog_products(category_id);
CREATE INDEX ix_catalog_family   ON catalog_products(family);
CREATE INDEX ix_catalog_model    ON catalog_products(model_code);

CREATE TABLE catalog_images (
    id                  TEXT PRIMARY KEY,
    catalog_product_id  TEXT NOT NULL REFERENCES catalog_products(id),
    kind                TEXT NOT NULL CHECK (kind IN ('thumbnail','gallery')),
    position            INTEGER NOT NULL DEFAULT 0,
    cloud_url           TEXT,
    local_path          TEXT,
    UNIQUE (catalog_product_id, kind, position)
);
CREATE INDEX ix_catalog_images_product ON catalog_images(catalog_product_id);

-- catalog_version, attribute_defs (filter definitions for the UI)
CREATE TABLE catalog_meta (
    key                 TEXT PRIMARY KEY,
    value               TEXT NOT NULL
);

-- Link a franchise inventory item to its catalog model.
-- Deliberately no FOREIGN KEY: avoids sync-order failures.
ALTER TABLE products ADD COLUMN catalog_product_id TEXT;
CREATE UNIQUE INDEX ux_products_catalog ON products(catalog_product_id)
    WHERE catalog_product_id IS NOT NULL;