-- Columns the backend's products table already has (backend migrations 002/003)
-- plus the link to the catalog. Without these, pushing a products row fails.
ALTER TABLE products ADD COLUMN IF NOT EXISTS image_filename      TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS product_type        TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS capacity            TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS inverter_type       TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS credit_price        INTEGER;
ALTER TABLE products ADD COLUMN IF NOT EXISTS original_price      INTEGER;
ALTER TABLE products ADD COLUMN IF NOT EXISTS warranty            TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS card_discount       TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS description         TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS specs               TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS url                 TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS catalog_product_id  TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_products_catalog
    ON products(catalog_product_id) WHERE catalog_product_id IS NOT NULL;