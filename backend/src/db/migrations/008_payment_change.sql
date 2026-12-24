-- Cash handed over and change given back. `amount` stays the money applied to the sale/plan/balance;
-- tendered_amount - amount = change_amount, returned to the customer on the spot, so the drawer only ever
-- gains `amount`. NULL tendered_amount = a payment recorded before this change (or a non-cash payment).
ALTER TABLE payments ADD COLUMN tendered_amount INTEGER;
ALTER TABLE payments ADD COLUMN change_amount   INTEGER NOT NULL DEFAULT 0;
