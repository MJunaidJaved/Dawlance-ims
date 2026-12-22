-- Add image_filename to products (nullable — not all products have scraped images)
ALTER TABLE products ADD COLUMN image_filename TEXT;
