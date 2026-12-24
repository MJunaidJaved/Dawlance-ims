// Scenarios the shop actually performs, run through the real web API. Each one checks that every screen that
// should reflect the change really does (dashboard, reports, stock, payments, customers).
const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10); // shop date (UTC+5)

export async function runScenarios({ call, check, pool, assert }) {
  const q = `from=${today}&to=${today}`;
  const cashSale = (extra = {}) => call('POST', '/api/sales', {
    saleType: 'cash', saleDate: today, paymentMethod: 'cash',
    items: [{ productId: 'p1', quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 0 }], ...extra,
  });

  await check('health + boot', async () => { const r = await call('GET', '/api/health'); assert.equal(r.status, 200); });

  await check('every analytics endpoint answers on an empty shop (no SQL errors on Postgres)', async () => {
    for (const p of ['overview', 'snapshot', 'trends', 'breakdown', 'hourly', 'collections', 'receivables', 'pending-payments', 'stock-history', 'stock-statement', 'supplier-payables', 'closing-history', 'sale-returns', 'audit-log', 'cash-position']) {
      const r = await call('GET', `/api/analytics/${p}?${q}&date=${today}`);
      assert.equal(r.status, 200, `${p} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    }
    for (const p of ['upcoming-dues', 'low-stock']) {
      const r = await call('GET', `/api/dashboard/${p}`); assert.equal(r.status, 200, `${p} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    }
  });

  let saleId;
  await check('a cash sale is accepted and returns the change', async () => {
    const r = await cashSale({ amountTendered: 12000000 });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.changeDue, 2000000);
    saleId = r.body.data.id;
  });

  await check('DASHBOARD reflects the sale (revenue, count, cost)', async () => {
    const r = await call('GET', `/api/analytics/overview?${q}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.data.totals.sales_count, 1, JSON.stringify(r.body.data.totals));
    assert.equal(r.body.data.totals.revenue, 10000000);
    assert.equal(r.body.data.totals.cost, 7000000, 'cost comes from the product when the till sends 0');
  });
  await check('DASHBOARD money collected includes the cash sale, not the change', async () => {
    const r = await call('GET', `/api/analytics/overview?${q}`);
    const cash = r.body.data.collections.filter(c => c.method === 'cash').reduce((s, c) => s + c.amount, 0);
    assert.equal(cash, 10000000);
  });
  await check('PREVIOUS DASHBOARD BUILD still gets real numbers (website and API deploy separately)', async () => {
    const sum = await call('GET', `/api/dashboard/summary?asOf=${today}`);
    assert.equal(sum.status, 200);
    assert.equal(sum.body.data.today_sales_count, 1);
    assert.equal(sum.body.data.today_sales_amount, 10000000);
    const list = await call('GET', `/api/dashboard/today-sales?asOf=${today}`);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].total_payable, 10000000);
  });
  await check('TRENDS chart has today', async () => {
    const r = await call('GET', `/api/analytics/trends?${q}`);
    assert.deepEqual(r.body.data.map(d => [d.date, d.revenue]), [[today, 10000000]]);
  });
  await check('TOP PRODUCTS / category / sale type show it', async () => {
    const r = await call('GET', `/api/analytics/breakdown?${q}`);
    assert.equal(r.body.data.top_products[0]?.name, 'Fridge 100');
    assert.equal(r.body.data.by_category[0]?.revenue, 10000000);
    assert.equal(r.body.data.by_sale_type[0]?.sale_type, 'cash');
  });
  await check('BUSIEST HOURS has a bucket for now', async () => {
    const r = await call('GET', `/api/analytics/hourly?${q}`);
    assert.equal(r.body.data.reduce((s, h) => s + h.sales_count, 0), 1);
  });
  await check('STOCK: on hand dropped by one and history shows the sale', async () => {
    const stock = await call('GET', '/api/inventory/stock');
    assert.equal(stock.body.data.find(s => s.product_id === 'p1').qty_on_hand, 9);
    const hist = await call('GET', `/api/analytics/stock-history?${q}&type=sale`);
    assert.equal(hist.body.data.length, 1);
    const st = await call('GET', `/api/analytics/stock-statement?${q}`);
    const row = st.body.data.find(s => s.product_id === 'p1');
    assert.equal(row.closing, 9);
  });
  await check('SALES LIST shows it fully paid', async () => {
    const r = await call('GET', '/api/sales');
    const s = r.body.data.find(x => x.id === saleId);
    assert.ok(s, 'sale listed');
    assert.equal(s.amount_paid, 10000000, 'a cash sale must show as paid');
    assert.equal(s.balance, 0);
  });
  await check('PAYMENTS LIST shows the receipt as verified (no SQL error)', async () => {
    const r = await call('GET', '/api/payments');
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
    assert.equal(r.body.data.length, 1);
    assert.equal(r.body.data[0].verified, 1);
  });
  await check('DAY CLOSING cash position counts the sale', async () => {
    const r = await call('GET', `/api/analytics/cash-position?date=${today}`);
    assert.equal(r.body.data.cash_in, 10000000);
  });
  await check('REPORT: sales report lists the sale, paid in full (not an empty stub)', async () => {
    const r = await call('GET', `/api/reports/sales?${q}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.data.length, 1);
    assert.equal(r.body.data[0].balance, 0);
  });

  let customerId;
  await check('create a customer, then a credit sale for them', async () => {
    const c = await call('POST', '/api/customers', { fullName: 'Ali Khan', phone: '03001234567' });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    customerId = c.body.data.id;
    const dup = await call('POST', '/api/customers', { fullName: 'Other', phone: '03001234567' });
    assert.equal(dup.status, 409);
    const s = await call('POST', '/api/sales', { saleType: 'credit', customerId, saleDate: today, items: [{ productId: 'p2', quantity: 1, unitCashPrice: 8000000, unitSalePrice: 8000000, unitCost: 0 }] });
    assert.equal(s.status, 201, JSON.stringify(s.body));
  });
  await check('CUSTOMERS list shows the balance owed; dashboard snapshot agrees', async () => {
    const list = await call('GET', '/api/customers');
    assert.equal(list.body.data.find(c => c.id === customerId).balance, 8000000);
    const snap = await call('GET', `/api/analytics/snapshot?asOf=${today}`);
    assert.equal(snap.body.data.receivables.outstanding, 8000000);
    assert.equal(snap.body.data.receivables.customers_owing, 1);
    const recv = await call('GET', `/api/analytics/receivables?asOf=${today}`);
    assert.equal(recv.body.data.customers[0].balance, 8000000);
  });
  await check('overview now counts BOTH sales (credit is revenue, not collected)', async () => {
    const r = await call('GET', `/api/analytics/overview?${q}`);
    assert.equal(r.body.data.totals.sales_count, 2);
    assert.equal(r.body.data.totals.revenue, 18000000);
    const collected = r.body.data.collections.reduce((s, c) => s + c.amount, 0);
    assert.equal(collected, 10000000);
  });

  await check('selling more than is in stock is refused and changes nothing', async () => {
    const before = (await call('GET', `/api/analytics/overview?${q}`)).body.data.totals.sales_count;
    const r = await cashSale({ items: [{ productId: 'p2', quantity: 99, unitCashPrice: 1, unitSalePrice: 1, unitCost: 0 }] });
    assert.equal(r.status, 400);
    assert.equal((await call('GET', `/api/analytics/overview?${q}`)).body.data.totals.sales_count, before);
  });
  await check('the same sale id sent twice is recorded once (double tap / dropped connection)', async () => {
    const id = '0190aaaa-0000-7000-8000-000000000001';
    const body = { id, saleType: 'cash', saleDate: today, items: [{ productId: 'p1', quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 0 }] };
    const [a, b] = await Promise.all([call('POST', '/api/sales', body), call('POST', '/api/sales', body)]);
    assert.ok([a.status, b.status].every(s => s === 201), `${a.status} ${b.status} ${JSON.stringify([a.body, b.body]).slice(0, 300)}`);
    assert.equal(a.body.data.saleNo, b.body.data.saleNo);
    const n = await pool.query(`SELECT COUNT(*)::int AS c FROM sales WHERE id = $1`, [id]);
    assert.equal(n.rows[0].c, 1);
    const pay = await pool.query(`SELECT COUNT(*)::int AS c FROM payments WHERE sale_id = $1`, [id]);
    assert.equal(pay.rows[0].c, 1, 'one payment, not two');
  });
  await check('two buyers racing for the last unit: exactly one wins, stock never goes negative', async () => {
    await pool.query(`INSERT INTO stock_movements (id, branch_id, product_id, qty_change, movement_type, created_by, device_id, created_at) VALUES ('mx','b1','p2',-3,'adjustment','sim-user','web1',now()::text)`);
    const onHand = (await call('GET', '/api/inventory/stock')).body.data.find(s => s.product_id === 'p2').qty_on_hand;
    assert.equal(onHand, 1);
    const one = () => call('POST', '/api/sales', { saleType: 'cash', saleDate: today, items: [{ productId: 'p2', quantity: 1, unitCashPrice: 8000000, unitSalePrice: 8000000, unitCost: 0 }] });
    const rs = await Promise.all([one(), one(), one()]);
    assert.equal(rs.filter(r => r.status === 201).length, 1, rs.map(r => r.status).join());
    const after = (await call('GET', '/api/inventory/stock')).body.data.find(s => s.product_id === 'p2').qty_on_hand;
    assert.equal(after, 0);
  });

  await check('the new sync triggers log web writes for the desktop to pull', async () => {
    const r = await pool.query(`SELECT table_name, COUNT(*)::int AS c FROM sync_log WHERE device_id = 'web' GROUP BY table_name`);
    const names = new Set(r.rows.map(x => x.table_name));
    for (const t of ['sales', 'sale_items', 'payments', 'stock_movements', 'customers']) assert.ok(names.has(t), `${t} not logged: ${[...names]}`);
  });

  await check('expenses: add, appears in reports, net figures use it, void removes it', async () => {
    const e = await call('POST', '/api/expenses', { expenseDate: today, category: 'Rent', amount: 500000, paidFromCash: true });
    assert.equal(e.status, 201, JSON.stringify(e.body));
    const o = await call('GET', `/api/analytics/overview?${q}`);
    assert.equal(o.body.data.expenses.amount, 500000);
    const cp = await call('GET', `/api/analytics/cash-position?date=${today}`);
    assert.equal(cp.body.data.expenses_cash, 500000);
    const v = await call('POST', `/api/expenses/${e.body.data.id}/void`, { reason: 'test void' });
    assert.equal(v.status, 200);
    assert.equal((await call('GET', `/api/analytics/overview?${q}`)).body.data.expenses.amount, 0);
  });

  let supplierId;
  await check('SUPPLIER + PURCHASE: receiving stock raises stock on hand, and dashboard/reports agree', async () => {
    const sup = await call('POST', '/api/suppliers', { name: 'Dawlance Corp', phone: '0300' });
    assert.equal(sup.status, 201, JSON.stringify(sup.body));
    supplierId = sup.body.data.id;
    assert.equal((await call('GET', '/api/suppliers')).body.data.length, 1);
    const before = (await call('GET', '/api/inventory/stock')).body.data.find(s => s.product_id === 'p1').qty_on_hand;
    const pu = await call('POST', '/api/purchases', { supplierId, purchaseDate: today, items: [{ productId: 'p1', quantity: 4, unitCost: 7500000 }] });
    assert.equal(pu.status, 201, JSON.stringify(pu.body));
    const after = (await call('GET', '/api/inventory/stock')).body.data.find(s => s.product_id === 'p1').qty_on_hand;
    assert.equal(after, before + 4);
    const list = await call('GET', '/api/purchases');
    assert.equal(list.body.data[0].total_amount, 30000000);
    assert.equal(list.body.data[0].supplier_name, 'Dawlance Corp');
    const hist = await call('GET', `/api/analytics/stock-history?${q}&type=purchase`);
    assert.ok(hist.body.data.length >= 1);
    const st = await call('GET', `/api/reports/stock-on-hand`);
    assert.equal(st.body.data.find(x => x.product_id === 'p1').qty_on_hand, after);
    const pay = await call('GET', '/api/analytics/supplier-payables');
    assert.equal(pay.body.data.find(x => x.supplier_id === supplierId).purchased, 30000000);
  });
  await check('PURCHASE: same id twice records once; serial count mismatch and bad input are refused', async () => {
    const body = { id: '0190bbbb-0000-7000-8000-000000000001', supplierId, purchaseDate: today, items: [{ productId: 'p2', quantity: 2, unitCost: 5000000 }] };
    const [a, b] = await Promise.all([call('POST', '/api/purchases', body), call('POST', '/api/purchases', body)]);
    assert.ok(a.status === 201 && b.status === 201, `${a.status} ${b.status} ${JSON.stringify([a.body, b.body]).slice(0, 200)}`);
    const n = await pool.query(`SELECT COUNT(*)::int AS c FROM stock_movements WHERE ref_id = $1`, [body.id]);
    assert.equal(n.rows[0].c, 1, 'stock added once');
    assert.equal((await call('POST', '/api/purchases', { supplierId, purchaseDate: today, items: [{ productId: 'p1', quantity: 2, unitCost: 1, serialNos: ['A'] }] })).status, 400);
    assert.equal((await call('POST', '/api/purchases', { supplierId, purchaseDate: today, items: [{ productId: 'p1', quantity: -1, unitCost: 1 }] })).status, 400);
    assert.equal((await call('POST', '/api/purchases', { supplierId: 'nope', purchaseDate: today, items: [{ productId: 'p1', quantity: 1, unitCost: 1 }] })).status, 404);
  });

  await check('CREDIT PAYMENT with change: balance falls, collections rise, change not counted', async () => {
    const beforeSnap = (await call('GET', `/api/analytics/snapshot?asOf=${today}`)).body.data.receivables.outstanding;
    const pay = await call('POST', '/api/payments', { customerId, purpose: 'credit', method: 'cash', amount: 10000000 }); // owes 8,000,000 (p2 credit sale)
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    assert.deepEqual([pay.body.data.applied, pay.body.data.changeDue], [8000000, 2000000]);
    const snap = (await call('GET', `/api/analytics/snapshot?asOf=${today}`)).body.data.receivables;
    assert.equal(snap.outstanding, beforeSnap - 8000000);
    assert.equal(snap.customers_owing, 0);
    assert.equal((await call('GET', '/api/customers')).body.data.find(c => c.id === customerId).balance, 0);
    const cash = (await call('GET', `/api/analytics/overview?${q}`)).body.data.collections.filter(c => c.method === 'cash').reduce((s, c) => s + c.amount, 0);
    assert.ok(cash >= 18000000);
    assert.equal((await call('POST', '/api/payments', { customerId, purpose: 'credit', method: 'cash', amount: 100 })).status, 400, 'nothing left to collect');
  });
  await check('PAYMENT replay by id is recorded once and returns the same change', async () => {
    const cr = await call('POST', '/api/sales', { saleType: 'credit', customerId, saleDate: today, items: [{ productId: 'p1', quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 0 }] });
    const id = '0190cccc-0000-7000-8000-000000000001';
    const body = { id, customerId, saleId: cr.body.data.id, purpose: 'credit', method: 'cash', amount: 12000000 };
    const [a, b] = await Promise.all([call('POST', '/api/payments', body), call('POST', '/api/payments', body)]);
    assert.ok(a.status === 201 && b.status === 201, `${a.status} ${b.status} ${JSON.stringify([a.body, b.body]).slice(0, 300)}`);
    assert.equal(a.body.data.changeDue, 2000000); assert.equal(b.body.data.changeDue, 2000000);
    assert.equal((await pool.query(`SELECT COUNT(*)::int AS c FROM payments WHERE id = $1`, [id])).rows[0].c, 1);
  });
  await check('BANK PAYMENT: does not count until verified; verifying moves it into collections and the list', async () => {
    const cr = await call('POST', '/api/sales', { saleType: 'credit', customerId, saleDate: today, items: [{ productId: 'p1', quantity: 1, unitCashPrice: 10000000, unitSalePrice: 10000000, unitCost: 0 }] });
    const owedBefore = (await call('GET', `/api/analytics/snapshot?asOf=${today}`)).body.data.receivables.outstanding;
    const pay = await call('POST', '/api/payments', { customerId, saleId: cr.body.data.id, purpose: 'credit', method: 'bank', transactionRef: 'TID-1', amount: 10000000 });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    assert.equal((await call('GET', `/api/analytics/snapshot?asOf=${today}`)).body.data.receivables.outstanding, owedBefore, 'pending payment must not reduce what is owed');
    assert.equal((await call('GET', `/api/analytics/snapshot?asOf=${today}`)).body.data.pending.pending_count, 1);
    assert.equal((await call('POST', '/api/payments', { customerId, saleId: cr.body.data.id, purpose: 'credit', method: 'bank', transactionRef: 'TID-1', amount: 1 })).status, 409, 'same reference twice');
    assert.equal((await call('POST', `/api/payments/${pay.body.data.id}/verify`, { status: 'verified' })).status, 400, 'old field names are refused, not silently ignored');
    const v = await call('POST', `/api/payments/${pay.body.data.id}/verify`, { decision: 'verified' });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    const snap = (await call('GET', `/api/analytics/snapshot?asOf=${today}`)).body.data;
    assert.equal(snap.receivables.outstanding, owedBefore - 10000000);
    assert.equal(snap.pending.pending_count, 0);
    const list = (await call('GET', '/api/payments')).body.data.find(p => p.id === pay.body.data.id);
    assert.equal(list.verified, 1);
    assert.equal((await call('POST', `/api/payments/${pay.body.data.id}/verify`, { decision: 'rejected' })).status, 200, 'latest decision wins');
    assert.equal((await call('GET', '/api/payments')).body.data.find(p => p.id === pay.body.data.id).verified, 0);
  });

  await check('NO NUMBER ARRIVES AS TEXT: every money/count/quantity field is a real number on every list endpoint', async () => {
    const bad = [];
    const scan = (path, v, where = '') => {
      if (Array.isArray(v)) { v.slice(0, 50).forEach((x, i) => scan(path, x, `${where}[${i}]`)); return; }
      if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          if (typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x) && /(amount|balance|total|qty|price|cost|paid|count|units|revenue|stock|cash|due|owed|seq_no)/i.test(k)) bad.push(`${path} ${where}.${k}="${x}"`);
          else scan(path, x, `${where}.${k}`);
        }
      }
    };
    for (const p of ['/api/customers', '/api/sales', '/api/payments', '/api/purchases', '/api/suppliers', '/api/inventory/stock', '/api/products', '/api/categories',
      `/api/analytics/overview?${q}`, `/api/analytics/trends?${q}`, `/api/analytics/breakdown?${q}`, `/api/analytics/collections?${q}`, `/api/analytics/snapshot?asOf=${today}`,
      `/api/analytics/receivables?asOf=${today}`, `/api/analytics/stock-statement?${q}`, `/api/analytics/supplier-payables`, `/api/analytics/hourly?${q}`,
      '/api/dashboard/low-stock', `/api/dashboard/upcoming-dues?asOf=${today}`, `/api/reports/sales?${q}`, '/api/reports/stock-on-hand', '/api/reports/customer-balances']) {
      const r = await call('GET', p);
      assert.equal(r.status, 200, `${p} ${r.status}`);
      scan(p, r.body.data);
    }
    assert.deepEqual(bad.slice(0, 5), []);
  });

  await check('EVERY SCREEN AGREES: one set of facts, read five ways', async () => {
    const o = (await call('GET', `/api/analytics/overview?${q}`)).body.data;
    const trend = (await call('GET', `/api/analytics/trends?${q}`)).body.data;
    const brk = (await call('GET', `/api/analytics/breakdown?${q}`)).body.data;
    const rep = (await call('GET', `/api/reports/sales?${q}`)).body.data;
    const sum = a => a.reduce((s, x) => s + x, 0);
    assert.equal(sum(trend.map(d => d.revenue)), o.totals.revenue, 'chart total = dashboard revenue');
    assert.equal(sum(trend.map(d => d.sales_count)), o.totals.sales_count);
    assert.equal(sum(brk.by_category.map(c => c.revenue)), o.totals.revenue, 'category split = revenue');
    assert.equal(sum(brk.by_sale_type.map(c => c.revenue)), o.totals.revenue, 'sale-type split = revenue');
    assert.equal(sum(rep.map(r => r.total_payable)), o.totals.revenue, 'sales report = dashboard revenue');
    assert.equal(rep.length, o.totals.sales_count);
    const stock = (await call('GET', '/api/inventory/stock')).body.data;
    const stmt = (await call('GET', `/api/analytics/stock-statement?${q}`)).body.data;
    for (const row of stmt) assert.equal(row.closing, stock.find(s => s.product_id === row.product_id).qty_on_hand, `stock statement closing = stock on hand for ${row.model_code}`);
    const cashIn = (await call('GET', `/api/analytics/cash-position?date=${today}`)).body.data.cash_in;
    const cashCollected = o.collections.filter(c => c.method === 'cash').reduce((s, c) => s + c.amount, 0);
    assert.equal(cashIn, cashCollected, 'day-closing cash = dashboard cash collected');
  });

  await check('PRODUCT PRICES: the API and the database both refuse a zero price', async () => {
    const base = { categoryId: 'cat1', modelCode: 'Z-1', name: 'Zero', isSerialized: false };
    assert.equal((await call('POST', '/api/products', { ...base, costPrice: 0, cashPrice: 100 })).status, 400);
    assert.equal((await call('POST', '/api/products', { ...base, costPrice: 100, cashPrice: 0 })).status, 400);
    const ok = await call('POST', '/api/products', { ...base, costPrice: 80, cashPrice: 100 });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal((await call('PUT', `/api/products/${ok.body.data.id}`, { cashPrice: 0 })).status, 400);
    await assert.rejects(pool.query(`UPDATE products SET cost_price = 0 WHERE id = $1`, [ok.body.data.id]), /products_prices_positive/);
    await assert.rejects(pool.query(`INSERT INTO products (id, category_id, model_code, name, cost_price, cash_price, created_at, updated_at) VALUES ('bad','cat1','BAD','Bad',0,1,'x','x')`), /products_prices_positive/);
  });

  await check('SALE SCREEN: customer search finds a new customer by name, phone or code; the list is not capped to one', async () => {
    const mk = n => call('POST', '/api/customers', { fullName: `Search Person ${n}`, phone: `0311000000${n}` });
    const [a, b] = [await mk(1), await mk(2)];
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    const all = (await call('GET', '/api/customers')).body.data;
    assert.ok(all.some(c => c.id === a.body.data.id) && all.some(c => c.id === b.body.data.id));
    const byName = (await call('GET', '/api/customers?q=search%20person%201')).body.data;
    assert.deepEqual(byName.map(c => c.id), [a.body.data.id]);
    const byPhone = (await call('GET', '/api/customers?q=03110000002')).body.data;
    assert.deepEqual(byPhone.map(c => c.id), [b.body.data.id]);
    const byCode = (await call('GET', `/api/customers?q=${encodeURIComponent(a.body.data.customerCode)}`)).body.data;
    assert.equal(byCode.length, 1);
    assert.equal((await call('GET', '/api/customers?q=%25')).body.data.length, 0, 'a % in the search is text, not a wildcard');
    assert.equal(typeof byName[0].balance, 'number');
  });
  await check('STANDARD PLANS: created on request, once, with ids that cannot duplicate; the sale screen lists them', async () => {
    assert.equal((await call('GET', '/api/installments/templates')).body.data.length, 0);
    const first = await call('POST', '/api/plan-templates/defaults');
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.data.created, 4);
    assert.equal((await call('POST', '/api/plan-templates/defaults')).body.data.created, 0, 'second request adds nothing');
    const list = (await call('GET', '/api/installments/templates')).body.data;
    assert.deepEqual(list.map(p => [p.sale_type, p.installments_count]), [['credit', null], ['installment', 3], ['installment', 6], ['installment', 12]]);
    assert.equal(list[0].credit_days, 30);
    assert.ok(list.every(p => p.markup_value === 0 && p.advance_value === 0), 'no invented rates');
  });
}
