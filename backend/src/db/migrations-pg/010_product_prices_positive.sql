-- Rule: from now on a product's selling price and cost price must be more than zero.
-- NOT VALID applies the rule to every new product and every price change but does not rewrite or reject the rows
-- that already exist, so deploying this never changes existing data. Once every product has a real or placeholder
-- price, run: ALTER TABLE products VALIDATE CONSTRAINT products_prices_positive;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_prices_positive;
ALTER TABLE products ADD CONSTRAINT products_prices_positive CHECK (cash_price > 0 AND cost_price > 0) NOT VALID;
