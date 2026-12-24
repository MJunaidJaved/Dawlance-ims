-- Rule: from now on a product's selling price and cost price must be more than zero. SQLite cannot add a CHECK to an
-- existing table, so refuse zero prices with triggers. They fire only when a price column is written, so rows that
-- already exist are left exactly as they are.
CREATE TRIGGER products_price_positive_ins BEFORE INSERT ON products
WHEN NEW.cash_price <= 0 OR NEW.cost_price <= 0
BEGIN SELECT RAISE(ABORT, 'Product prices must be more than zero'); END;

CREATE TRIGGER products_price_positive_upd BEFORE UPDATE OF cash_price, cost_price ON products
WHEN NEW.cash_price <= 0 OR NEW.cost_price <= 0
BEGIN SELECT RAISE(ABORT, 'Product prices must be more than zero'); END;
