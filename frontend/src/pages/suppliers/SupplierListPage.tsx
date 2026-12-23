import { useState } from 'react';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import { Button } from '@/components/base/Button.js';
import { Input } from '@/components/base/Input.js';
import { Modal } from '@/components/base/Modal.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';

interface Supplier { id: string; name: string; phone: string | null; address: string | null; }

export function SupplierListPage() {
  const api = useApi();
  const { addToast } = useToast();
  const { data, loading: fetching, refetch } = useQuery<Supplier[]>('/api/suppliers');
  const suppliers = Array.isArray(data) ? data : [];
  const [selected, setSelected] = useState<Supplier | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const [loading, setLoading] = useState(false);

  async function handleCreate() {
    if (!form.name.trim()) return;
    setLoading(true);
    try {
      await api.post('/api/suppliers', form);
      addToast('success', 'Supplier created');
      setModalOpen(false);
      setForm({ name: '', phone: '', email: '' });
      refetch();
    } finally { setLoading(false); }
  }

  const cols: Column<Supplier>[] = [
    { key: 'name',  header: 'Name',  render: r => r.name, sortable: true },
    { key: 'phone',   header: 'Phone',   width: 130, render: r => r.phone ?? '--' },
    { key: 'address', header: 'Address',             render: r => r.address ?? '--' },
  ];

  return (
    <>
      <PageLayout
        actions={[
          { label: '+ New Supplier', primary: true, onClick: () => setModalOpen(true) },
          { label: 'Refresh', onClick: () => refetch() },
        ]}
        detailTitle={selected?.name}
        onDetailClose={() => setSelected(null)}
        detailContent={selected ? (
          <div>
            <DetailKV label="Name"  value={selected.name} />
            <DetailKV label="Phone" value={selected.phone ?? '--'} />
            <DetailKV label="Address" value={selected.address ?? '--'} />
          </div>
        ) : null}
      >
        <DataTable
          columns={cols}
          rows={suppliers}
          rowKey={r => r.id}
          loading={fetching}
          selectedId={selected?.id}
          onSelect={row => setSelected(row)}
          emptyMessage="No suppliers found"
        />
      </PageLayout>
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New Supplier"
        footer={<><Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button><Button onClick={handleCreate} disabled={loading}>Create</Button></>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Input label="Supplier Name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoFocus />
          <Input label="Phone" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
          <Input label="Email" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
        </div>
      </Modal>
    </>
  );
}
