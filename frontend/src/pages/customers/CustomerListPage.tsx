import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { Modal } from '@/components/base/Modal.js';
import { Input } from '@/components/base/Input.js';
import { Button } from '@/components/base/Button.js';
import { formatPhone, formatDate } from '@/utils/format.js';
import { useDebounce } from '@/hooks/useDebounce.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';

interface Customer {
  id: string;
  customer_code: string;
  full_name: string;
  phone: string;
  cnic: string | null;
  address: string | null;
  status: string;
  credit_limit: number | null;
  created_at: string;
  balance: number;
  total_purchases: number;
  last_purchase_date: string | null;
  active_installments: number;
  has_overdue: number;
}

type SortKey = 'full_name' | 'balance' | 'last_purchase_date' | 'total_purchases';
type FilterKey = 'all' | 'credit' | 'installment' | 'overdue';

function isActiveCustomer(c: Customer): boolean {
  if (!c.last_purchase_date) return false;
  const days = (Date.now() - new Date(c.last_purchase_date).getTime()) / 86400000;
  return days <= 90;
}

export function CustomerListPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sortKey, setSortKey] = useState<SortKey>('full_name');
  const [sortAsc, setSortAsc] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [newForm, setNewForm] = useState({ full_name: '', phone: '', cnic: '', address: '' });
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebounce(search, 300);

  const url = filter !== 'all' ? `/api/customers?filter=${filter}` : '/api/customers';
  const { data, loading, error, refetch } = useQuery<Customer[]>(url);

  const rows = useMemo(() => {
    let list = Array.isArray(data) ? data : [];
    const q = debouncedSearch.toLowerCase();
    if (q) {
      list = list.filter(c =>
        c.full_name.toLowerCase().includes(q) ||
        c.phone.includes(q) ||
        c.customer_code.toLowerCase().includes(q) ||
        (c.address ?? '').toLowerCase().includes(q),
      );
    }
    list = [...list].sort((a, b) => {
      let va: string | number | null, vb: string | number | null;
      if (sortKey === 'full_name') { va = a.full_name; vb = b.full_name; }
      else if (sortKey === 'balance') { va = a.balance; vb = b.balance; }
      else if (sortKey === 'last_purchase_date') { va = a.last_purchase_date ?? ''; vb = b.last_purchase_date ?? ''; }
      else { va = a.total_purchases; vb = b.total_purchases; }
      if (va === vb) return 0;
      const cmp = (va ?? 0) < (vb ?? 0) ? -1 : 1;
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [data, debouncedSearch, sortKey, sortAsc]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc(x => !x);
    else { setSortKey(key); setSortAsc(true); }
  }

  function SortHeader({ col, label }: { col: SortKey; label: string }) {
    const active = sortKey === col;
    return (
      <span
        style={{ cursor: 'pointer', userSelect: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}
        onClick={() => toggleSort(col)}
      >
        {label}
        <span style={{ opacity: active ? 1 : 0.3, fontSize: 10 }}>{active && !sortAsc ? '▼' : '▲'}</span>
      </span>
    );
  }

  const cols: Column<Customer>[] = [
    { key: 'code',    header: 'Code',           width: 100, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.customer_code}</span> },
    { key: 'name',    header: <SortHeader col="full_name" label="Name" />,        width: 180, render: r => <span style={{ fontWeight: 600, fontSize: 14 }}>{r.full_name}</span> },
    { key: 'phone',   header: 'Phone',           width: 120, render: r => <span style={{ fontSize: 13 }}>{formatPhone(r.phone)}</span> },
    { key: 'address', header: 'City / Area',     width: 130, render: r => <span style={{ fontSize: 12, color: 'var(--color-gray-600)' }}>{r.address ?? '—'}</span> },
    { key: 'purchases', header: <SortHeader col="total_purchases" label="Purchases" />, width: 90, render: r => <span style={{ fontSize: 13 }}>{r.total_purchases}</span>, align: 'center' },
    { key: 'balance', header: <SortHeader col="balance" label="Balance" />,       width: 120,
      render: r => r.balance > 0
        ? <MoneyDisplay amount={r.balance} color="owed" />
        : <span style={{ color: 'var(--color-gray-400)', fontSize: 12 }}>Clear</span>,
      align: 'right' },
    { key: 'last',    header: <SortHeader col="last_purchase_date" label="Last Purchase" />, width: 110,
      render: r => r.last_purchase_date
        ? <span style={{ fontSize: 12 }}>{formatDate(r.last_purchase_date)}</span>
        : <span style={{ color: 'var(--color-gray-400)', fontSize: 12 }}>—</span> },
    { key: 'activity', header: 'Activity',       width: 80,
      render: r => isActiveCustomer(r)
        ? <Badge variant="success">Active</Badge>
        : <Badge variant="default">Inactive</Badge> },
  ];

  const FILTERS: { key: FilterKey; label: string }[] = [
    { key: 'all',         label: 'All Customers' },
    { key: 'credit',      label: 'Credit (Udhaar)' },
    { key: 'installment', label: 'Installment' },
    { key: 'overdue',     label: 'Overdue' },
  ];

  async function handleAddCustomer() {
    if (!newForm.full_name || !newForm.phone) {
      addToast('error', 'Name and phone are required');
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/customers', {
        fullName: newForm.full_name,
        phone: newForm.phone,
        cnic: newForm.cnic || undefined,
        address: newForm.address || undefined,
      });
      addToast('success', 'Customer created');
      setAddOpen(false);
      setNewForm({ full_name: '', phone: '', cnic: '', address: '' });
      refetch();
    } catch {
      addToast('error', 'Failed to create customer');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-gray-50)' }}>
      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'var(--color-white)', borderBottom: '1px solid var(--color-gray-200)', flexShrink: 0 }}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>Customers</span>
        <span style={{ flex: 1 }} />
        <Button size="toolbar" variant="primary" onClick={() => setAddOpen(true)}>+ Add Customer</Button>
        <Button size="toolbar" variant="secondary" onClick={() => refetch()}>Refresh</Button>
      </div>

      {/* Search */}
      <div style={{ padding: '10px 12px 0', flexShrink: 0 }}>
        <input
          type="text"
          placeholder="Search by name, phone, customer code, city..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{
            width: '100%',
            height: 40,
            fontSize: 14,
            padding: '0 12px',
            border: '1.5px solid var(--color-gray-300)',
            background: 'var(--color-white)',
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
      </div>

      {/* Filter tabs */}
      <div style={{ display: 'flex', gap: 0, padding: '8px 12px 0', flexShrink: 0, borderBottom: '1px solid var(--color-gray-200)' }}>
        {FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            style={{
              padding: '5px 14px',
              fontSize: 12,
              fontWeight: filter === f.key ? 700 : 400,
              background: filter === f.key ? 'var(--color-black)' : 'transparent',
              color: filter === f.key ? 'var(--color-white)' : 'var(--color-gray-600)',
              border: 'none',
              cursor: 'pointer',
              borderBottom: filter === f.key ? '2px solid var(--color-black)' : '2px solid transparent',
              marginBottom: -1,
            }}
          >
            {f.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--color-gray-500)', alignSelf: 'center', paddingRight: 4 }}>
          {rows.length} customer{rows.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Table */}
      <div style={{ flex: 1, overflow: 'hidden', background: 'var(--color-white)' }}>
        {error ? (
          <div style={{ padding: 16, color: 'var(--color-error)', fontSize: 13 }}>
            Could not load customers.{' '}
            <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>Retry</button>
          </div>
        ) : (
          <DataTable
            columns={cols}
            rows={rows}
            rowKey={r => r.id}
            loading={loading}
            onDoubleClick={c => navigate(`/customers/${c.id}`)}
            emptyMessage={loading ? '' : 'No customers found'}
          />
        )}
      </div>

      {/* Add Customer Dialog */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add New Customer" size="sm"
        footer={
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleAddCustomer} disabled={saving}>
              {saving ? 'Creating...' : 'Create Customer'}
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Input label="Full Name *" value={newForm.full_name} onChange={e => setNewForm(f => ({ ...f, full_name: e.target.value }))} />
          <Input label="Phone *" value={newForm.phone} onChange={e => setNewForm(f => ({ ...f, phone: e.target.value }))} />
          <Input label="CNIC" value={newForm.cnic} onChange={e => setNewForm(f => ({ ...f, cnic: e.target.value }))} />
          <Input label="Address / City" value={newForm.address} onChange={e => setNewForm(f => ({ ...f, address: e.target.value }))} />
        </div>
      </Modal>
    </div>
  );
}
