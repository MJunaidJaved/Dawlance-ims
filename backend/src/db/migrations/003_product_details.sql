-- Add enriched product detail columns
ALTER TABLE products ADD COLUMN product_type    TEXT;
ALTER TABLE products ADD COLUMN capacity        TEXT;
ALTER TABLE products ADD COLUMN inverter_type   TEXT;
ALTER TABLE products ADD COLUMN credit_price    INTEGER;
ALTER TABLE products ADD COLUMN original_price  INTEGER;
ALTER TABLE products ADD COLUMN warranty        TEXT;
ALTER TABLE products ADD COLUMN card_discount   TEXT;
ALTER TABLE products ADD COLUMN description     TEXT;
ALTER TABLE products ADD COLUMN specs           TEXT;   -- JSON object { "Width (cm)": "62", ... }
ALTER TABLE products ADD COLUMN url             TEXT;
