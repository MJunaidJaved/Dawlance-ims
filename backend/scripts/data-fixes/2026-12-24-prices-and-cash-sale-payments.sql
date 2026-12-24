-- ONE-OFF DATA FIX for the live Supabase database. NOT a migration and never run automatically: paste it into the
-- Supabase SQL editor (or psql) yourself, once, after checking it. It is safe to run twice.
--
--  1. Products with no price get a placeholder: selling price Rs 10,000 where it is 0, and cost = selling price
--     (no profit assumed) where the cost is 0. Models that were unpriced stay inactive (hidden from sale).
--  2. Cash sales made before payments were recorded get the payment they should have had (whole total, cash, at the
--     time of the sale), so they stop showing as unpaid and their cash reaches collections and the day's cash count.
-- Every change is written to audit_log. Everything runs in one transaction: it all happens or none of it does.
BEGIN;

INSERT INTO audit_log (id, table_name, record_id, action, old_values, new_values, user_id, device_id, created_at)
SELECT gen_random_uuid()::text, 'products', p.id, 'update',
       json_build_object('cash_price', p.cash_price, 'cost_price', p.cost_price)::text,
       json_build_object('cash_price', CASE WHEN p.cash_price <= 0 THEN 1000000 ELSE p.cash_price END,
                         'cost_price', CASE WHEN p.cost_price > 0 THEN p.cost_price
                                            WHEN p.cash_price > 0 THEN p.cash_price ELSE 1000000 END,
                         'reason', 'placeholder price: a product price may never be zero')::text,
       (SELECT id FROM users WHERE is_active = 1 ORDER BY created_at LIMIT 1),
       (SELECT id FROM devices WHERE status = 'active' ORDER BY created_at LIMIT 1),
       to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM products p WHERE p.cash_price <= 0 OR p.cost_price <= 0;

UPDATE products SET cash_price = 1000000, updated_at = to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') WHERE cash_price <= 0;
UPDATE products SET cost_price = cash_price, updated_at = to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') WHERE cost_price <= 0;

DO $do$
DECLARE
  s RECORD; seq INTEGER; pid TEXT; rcpt TEXT;
  stamp TEXT := to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
BEGIN
  FOR s IN
    SELECT sa.id, sa.sale_no, sa.customer_id, sa.total_payable, sa.created_at, sa.created_by, sa.device_id, sa.branch_id,
           br.code AS branch_code, dv.code AS device_code
    FROM sales sa JOIN branches br ON br.id = sa.branch_id JOIN devices dv ON dv.id = sa.device_id
    WHERE sa.sale_type = 'cash' AND sa.is_opening_balance = 0 AND sa.total_payable > 0
      AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.sale_id = sa.id)
      AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type = 'sale' AND r.ref_id = sa.id)
    ORDER BY sa.created_at
  LOOP
    INSERT INTO document_sequences (device_id, doc_type, next_number) VALUES (s.device_id, 'receipt', 1)
      ON CONFLICT (device_id, doc_type) DO UPDATE SET next_number = document_sequences.next_number + 1
      RETURNING next_number INTO seq;
    rcpt := s.branch_code || '-' || s.device_code || '-R' || lpad(seq::text, 6, '0');
    pid := gen_random_uuid()::text;
    INSERT INTO payments (id, receipt_no, branch_id, customer_id, sale_id, purpose, method, amount, needs_verification,
                          received_by, received_at, notes, device_id, created_at, tendered_amount, change_amount)
    VALUES (pid, rcpt, s.branch_id, s.customer_id, s.id, 'cash_sale', 'cash', s.total_payable, 0, s.created_by, s.created_at,
            'Recorded afterwards: this cash sale was made before sale payments were recorded', s.device_id, stamp, s.total_payable, 0);
    INSERT INTO audit_log (id, table_name, record_id, action, new_values, user_id, device_id, created_at)
    VALUES (gen_random_uuid()::text, 'payments', pid, 'insert',
            json_build_object('receipt_no', rcpt, 'amount', s.total_payable, 'sale_no', s.sale_no, 'reason', 'backfill of missing cash-sale payment')::text,
            (SELECT id FROM users WHERE is_active = 1 ORDER BY created_at LIMIT 1), s.device_id, stamp);
  END LOOP;
END
$do$;

-- check before saving: all three numbers should be 0
SELECT (SELECT COUNT(*) FROM products WHERE cash_price <= 0 OR cost_price <= 0) AS products_still_zero,
       (SELECT COUNT(*) FROM sales s WHERE s.sale_type = 'cash' AND s.is_opening_balance = 0 AND s.total_payable > 0
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.sale_id = s.id)
          AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.ref_type = 'sale' AND r.ref_id = s.id)) AS cash_sales_still_unpaid;
COMMIT;
