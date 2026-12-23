import { useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { StatCard } from '@/components/data/StatCard.js';
import { Badge } from '@/components/base/Badge.js';
import { Button } from '@/components/base/Button.js';
import { formatPhone, formatCNIC, formatDate, formatMoney } from '@/utils/format.js';
import { useQuery } from '@/hooks/useQuery.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';

interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  phone: string;
  cnic: string | null;
  balance: number;
  credit_limit: number | null;
  status: string;
  address: string | null;
  created_at: string;
  total_purchases: number;
  last_purchase_date: string | null;
  active_installments: number;
}

interface Sale {
  id: string; sale_no: string; sale_date: string; sale_type: string;
  total_payable: number; amount_paid?: number;
}

interface Payment {
  id: string; receipt_no: string; received_at: string;
  amount: number; method: string; purpose: string;
  sale_id: string | null; plan_id: string | null;
}

interface LedgerRow {
  type: 'sale' | 'payment';
  date: string;
  ref_no: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

interface InstallmentPlan {
  id: string;
  status: string;
  start_date: string;
  financed_amount: number;
  advance_amount: number;
  installments_count: number;
  installment_amount: number;
  product_names: string;
  schedule?: ScheduleRow[];
}

interface ScheduleRow {
  id: string;
  seq_no: number;
  due_date: string;
  amount_due: number;
  amount_paid?: number;
}

type TabKey = 'overview' | 'purchases' | 'payments' | 'installments' | 'ledger' | 'profile';

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = useState<TabKey>('overview');
  const [expandedPlan, setExpandedPlan] = useState<string | null>(null);

  const { data: customer, loading, error, refetch } = useQuery<Customer>(id ? `/api/customers/${id}` : null);
  const { data: sales, loading: salesLoading } = useQuery<Sale[]>(id ? `/api/customers/${id}/sales` : null);
  const { data: payments, loading: paymentsLoading } = useQuery<Payment[]>(id ? `/api/customers/${id}/payments` : null);
  const { data: installments, loading: installmentsLoading } = useQuery<InstallmentPlan[]>(id ? `/api/customers/${id}/installments` : null);
  const { data: ledger, loading: ledgerLoading } = useQuery<LedgerRow[]>(id ? `/api/customers/${id}/ledger` : null);

  const safePayments = Array.isArray(payments) ? payments : [];
  const safeSales = Array.isArray(sales) ? sales : [];
  const safeInstallments = Array.isArray(installments) ? installments : [];
  const totalPaid = useMemo(() => safePayments.reduce((s, p) => s + p.amount, 0), [safePayments]);
  const totalPurchaseAmount = useMemo(() => safeSales.reduce((s, sa) => s + sa.total_payable, 0), [safeSales]);

  const TABS: { key: TabKey; label: string }[] = [
    { key: 'overview',      label: 'Overview' },
    { key: 'purchases',     label: 'Purchases' },
    { key: 'payments',      label: 'Payments' },
    { key: 'installments',  label: 'Installments' },
    { key: 'ledger',        label: 'Ledger' },
    { key: 'profile',       label: 'Profile' },
  ];

  const saleCols: Column<Sale>[] = [
    { key: 'no',    header: 'Sale No',  width: 150, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span> },
    { key: 'date',  header: 'Date',     width: 100, render: r => <span style={{ fontSize: 14 }}>{formatDate(r.sale_date)}</span> },
    { key: 'type',  header: 'Type',     width: 110, render: r => <Badge variant="default">{SALE_TYPE_LABELS[r.sale_type as keyof typeof SALE_TYPE_LABELS] ?? r.sale_type}</Badge> },
    { key: 'total', header: 'Total',    width: 120, render: r => <MoneyDisplay amount={r.total_payable} />, align: 'right' },
  ];

  const paymentCols: Column<Payment>[] = [
    { key: 'no',      header: 'Receipt No', width: 150, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.receipt_no}</span> },
    { key: 'date',    header: 'Date',       width: 110, render: r => <span style={{ fontSize: 14 }}>{formatDate(r.received_at)}</span> },
    { key: 'method',  header: 'Method',     width: 90,  render: r => <Badge variant="info">{r.method}</Badge> },
    { key: 'purpose', header: 'Purpose',    width: 100, render: r => <span style={{ fontSize: 13, textTransform: 'capitalize' }}>{r.purpose}</span> },
    { key: 'amount',  header: 'Amount',     width: 130, render: r => <MoneyDisplay amount={r.amount} color="paid" />, align: 'right' },
  ];

  const ledgerCols: Column<LedgerRow>[] = [
    { key: 'date',    header: 'Date',        width: 100, render: r => <span style={{ fontSize: 14 }}>{formatDate(r.date)}</span> },
    { key: 'ref',     header: 'Ref',         width: 150, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.ref_no}</span> },
    { key: 'desc',    header: 'Description', render: r => <span style={{ fontSize: 13 }}>{r.description}</span> },
    { key: 'debit',   header: 'Debit',       width: 120, render: r => r.debit > 0 ? <MoneyDisplay amount={r.debit} color="owed" /> : <span style={{ color: 'var(--color-gray-300)' }}>—</span>, align: 'right' },
    { key: 'credit',  header: 'Credit',      width: 120, render: r => r.credit > 0 ? <MoneyDisplay amount={r.credit} color="paid" /> : <span style={{ color: 'var(--color-gray-300)' }}>—</span>, align: 'right' },
    { key: 'bal',     header: 'Balance',     width: 130,
      render: r => <span style={{ fontSize: 14, fontWeight: 600, color: r.balance > 0 ? 'var(--color-error)' : 'var(--color-gray-700)' }}>{formatMoney(r.balance)}</span>,
      align: 'right' },
  ];

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-gray-50)' }}>
        <div style={{ padding: '10px 12px', background: 'var(--color-white)', borderBottom: '1px solid var(--color-gray-200)' }}>
          <div style={{ height: 16, width: 200, background: 'var(--color-gray-200)', borderRadius: 2 }} />
        </div>
        <div style={{ padding: 24, color: 'var(--color-gray-500)', fontSize: 13 }}>Loading customer...</div>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div style={{ padding: 24 }}>
        <div style={{ fontSize: 13, color: 'var(--color-error)' }}>
          Could not load customer.{' '}
          <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>Retry</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-gray-50)' }}>
      {/* Top Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--color-white)', borderBottom: '1px solid var(--color-gray-200)', flexShrink: 0 }}>
        <button
          onClick={() => navigate('/customers')}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, lineHeight: 1, color: 'var(--color-gray-700)', padding: '0 4px' }}
        >←</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 700, lineHeight: 1.2 }}>{customer.full_name}</div>
          <div style={{ fontSize: 12, color: 'var(--color-gray-500)', marginTop: 1 }}>
            {customer.customer_code} · {formatPhone(customer.phone)}
          </div>
        </div>
        <Button size="toolbar" variant="secondary" onClick={() => navigate(`/customers/${id}/edit`)}>Edit</Button>
        <Button size="toolbar" variant="primary" onClick={() => navigate(`/?customerId=${id}`)}>New Sale</Button>
      </div>

      {/* KPI Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, padding: '10px 12px', flexShrink: 0 }}>
        <StatCard label="Total Purchases" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{customer.total_purchases}</span>} loading={loading} />
        <StatCard label="Purchase Amount" value={<MoneyDisplay amount={totalPurchaseAmount} size="kpi" />} loading={salesLoading} />
        <StatCard label="Total Paid" value={<MoneyDisplay amount={totalPaid} size="kpi" color="paid" />} accent="success" loading={paymentsLoading} />
        <StatCard label="Outstanding" value={<MoneyDisplay amount={customer.balance} size="kpi" color={customer.balance > 0 ? 'owed' : 'default'} />} accent={customer.balance > 0 ? 'warning' : 'default'} loading={loading} />
        <StatCard label="Active Plans" value={<span style={{ fontSize: 20, fontWeight: 700 }}>{customer.active_installments}</span>} loading={loading} />
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--color-gray-200)', background: 'var(--color-white)', flexShrink: 0, padding: '0 12px' }}>
        {TABS.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            style={{
              padding: '7px 16px', fontSize: 13,
              fontWeight: tab === t.key ? 700 : 400,
              background: 'none',
              color: tab === t.key ? 'var(--color-black)' : 'var(--color-gray-600)',
              border: 'none',
              borderBottom: tab === t.key ? '2px solid var(--color-black)' : '2px solid transparent',
              marginBottom: -1, cursor: 'pointer',
            }}
          >{t.label}</button>
        ))}
      </div>

      {/* Tab Content */}
      <div style={{ flex: 1, overflow: 'auto', background: 'var(--color-white)' }}>

        {tab === 'overview' && (
          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Payment overview */}
            <div style={{ background: 'var(--color-gray-50)', border: '1px solid var(--color-gray-200)', padding: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, textTransform: 'uppercase', color: 'var(--color-gray-600)', letterSpacing: '0.03em' }}>Payment Summary</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>Total Payable</div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>{formatMoney(totalPurchaseAmount)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>Total Paid</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--color-success)' }}>{formatMoney(totalPaid)}</div>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>Remaining</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: customer.balance > 0 ? 'var(--color-error)' : 'var(--color-gray-700)' }}>
                    {formatMoney(customer.balance)}
                  </div>
                </div>
              </div>
            </div>

            {/* Recent purchases */}
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase', color: 'var(--color-gray-600)' }}>Recent Purchases</div>
              <DataTable
                columns={saleCols}
                rows={safeSales.slice(0, 5)}
                rowKey={r => r.id}
                loading={salesLoading}
                onDoubleClick={s => navigate(`/sales/${s.id}`)}
                emptyMessage="No purchases yet"
              />
              {safeSales.length > 5 && (
                <button onClick={() => setTab('purchases')} style={{ fontSize: 12, color: 'var(--color-primary)', background: 'none', border: 'none', cursor: 'pointer', padding: '6px 0' }}>
                  View all {safeSales.length} purchases →
                </button>
              )}
            </div>

            {/* Recent payments */}
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, textTransform: 'uppercase', color: 'var(--color-gray-600)' }}>Recent Payments</div>
              <DataTable
                columns={paymentCols}
                rows={safePayments.slice(0, 5)}
                rowKey={r => r.id}
                loading={paymentsLoading}
                emptyMessage="No payments recorded"
              />
              {safePayments.length > 5 && (
                <button onClick={() => setTab('payments')} style={{ fontSize: 12, color: 'var(--color-primary)', background: 'none', border: 'none', cursor: 'pointer', padding: '6px 0' }}>
                  View all {safePayments.length} payments →
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'purchases' && (
          <DataTable columns={saleCols} rows={safeSales} rowKey={r => r.id} loading={salesLoading} onDoubleClick={s => navigate(`/sales/${s.id}`)} emptyMessage="No purchases yet" />
        )}

        {tab === 'payments' && (
          <DataTable columns={paymentCols} rows={safePayments} rowKey={r => r.id} loading={paymentsLoading} emptyMessage="No payments recorded" />
        )}

        {tab === 'installments' && (
          <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {installmentsLoading ? (
              <div style={{ padding: 20, fontSize: 13, color: 'var(--color-gray-500)' }}>Loading installment plans...</div>
            ) : safeInstallments.length === 0 ? (
              <div style={{ padding: 20, fontSize: 13, color: 'var(--color-gray-400)', textAlign: 'center' }}>No installment plans</div>
            ) : safeInstallments.map(plan => (
              <div key={plan.id} style={{ border: '1px solid var(--color-gray-200)', background: 'var(--color-white)' }}>
                <div
                  onClick={() => setExpandedPlan(expandedPlan === plan.id ? null : plan.id)}
                  style={{ padding: '10px 14px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12, background: expandedPlan === plan.id ? 'var(--color-gray-50)' : 'transparent' }}
                >
                  <span style={{ fontSize: 16, color: 'var(--color-gray-400)' }}>{expandedPlan === plan.id ? '▼' : '▶'}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{plan.product_names}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-gray-500)' }}>
                      Started {formatDate(plan.start_date)} · {plan.installments_count} installments
                    </div>
                  </div>
                  <Badge variant={plan.status === 'active' ? 'info' : plan.status === 'completed' ? 'success' : 'warning'}>{plan.status}</Badge>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{formatMoney(plan.financed_amount)}</div>
                    <div style={{ fontSize: 11, color: 'var(--color-gray-500)' }}>Advance: {formatMoney(plan.advance_amount)}</div>
                  </div>
                </div>
                {expandedPlan === plan.id && plan.schedule && (
                  <div style={{ borderTop: '1px solid var(--color-gray-200)', padding: '8px 14px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ background: 'var(--color-gray-50)' }}>
                          <th style={{ padding: '5px 8px', textAlign: 'left', fontWeight: 600 }}>#</th>
                          <th style={{ padding: '5px 8px', textAlign: 'left', fontWeight: 600 }}>Due Date</th>
                          <th style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600 }}>Due</th>
                          <th style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 600 }}>Paid</th>
                          <th style={{ padding: '5px 8px', textAlign: 'center', fontWeight: 600 }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {plan.schedule.map(s => {
                          const paid = s.amount_paid ?? 0;
                          const isOverdue = paid < s.amount_due && new Date(s.due_date) < new Date();
                          const status = paid >= s.amount_due ? 'Paid' : paid > 0 ? 'Partial' : isOverdue ? 'Overdue' : 'Pending';
                          const statusV = paid >= s.amount_due ? 'success' as const : isOverdue ? 'error' as const : paid > 0 ? 'warning' as const : 'default' as const;
                          return (
                            <tr key={s.id} style={{ borderBottom: '1px solid var(--color-gray-100)' }}>
                              <td style={{ padding: '5px 8px' }}>{s.seq_no}</td>
                              <td style={{ padding: '5px 8px', color: isOverdue ? 'var(--color-error)' : 'inherit', fontWeight: isOverdue ? 600 : 400 }}>{formatDate(s.due_date)}</td>
                              <td style={{ padding: '5px 8px', textAlign: 'right' }}>{formatMoney(s.amount_due)}</td>
                              <td style={{ padding: '5px 8px', textAlign: 'right', color: 'var(--color-success)' }}>{formatMoney(paid)}</td>
                              <td style={{ padding: '5px 8px', textAlign: 'center' }}><Badge variant={statusV}>{status}</Badge></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'ledger' && (
          <DataTable columns={ledgerCols} rows={Array.isArray(ledger) ? ledger : []} rowKey={(_, i) => String(i)} loading={ledgerLoading} emptyMessage="No transactions yet" />
        )}

        {tab === 'profile' && customer && (
          <div style={{ padding: 20, maxWidth: 500 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', rowGap: 12, fontSize: 14 }}>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Customer Code</span>
              <span style={{ fontFamily: 'monospace' }}>{customer.customer_code}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Full Name</span>
              <span style={{ fontWeight: 600 }}>{customer.full_name}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Phone</span>
              <span>{formatPhone(customer.phone)}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>CNIC</span>
              <span>{customer.cnic ? formatCNIC(customer.cnic, true) : '—'}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Address</span>
              <span>{customer.address ?? '—'}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Credit Limit</span>
              <span>{formatMoney(customer.credit_limit ?? 0)}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Status</span>
              <span><Badge variant={customer.status === 'active' ? 'success' : 'default'}>{customer.status}</Badge></span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Joined</span>
              <span>{formatDate(customer.created_at)}</span>
              <span style={{ color: 'var(--color-gray-600)', fontWeight: 500 }}>Last Purchase</span>
              <span>{customer.last_purchase_date ? formatDate(customer.last_purchase_date) : '—'}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
