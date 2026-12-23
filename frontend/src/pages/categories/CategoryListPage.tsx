import { useState } from 'react';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import { Button } from '@/components/base/Button.js';
import { Input } from '@/components/base/Input.js';
import { Modal } from '@/components/base/Modal.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';

interface Category { id: string; name: string; product_count?: number; }

export function CategoryListPage() {
  const api = useApi();
  const { addToast } = useToast();
  const { data, loading, error, refetch } = useQuery<Category[]>('/api/categories');
  const [selected, setSelected] = useState<Category | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleCreate() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api.post('/api/categories', { name });
      addToast('success', 'Category created');
      setModalOpen(false);
      setName('');
      refetch();
    } finally { setSaving(false); }
  }

  const cols: Column<Category>[] = [
    { key: 'name',  header: 'Name',     render: r => r.name, sortable: true },
    { key: 'count', header: 'Products', width: 80, render: r => String(r.product_count ?? 0) },
  ];

  return (
    <>
      <PageLayout
        actions={[
          { label: '+ New Category', primary: true, onClick: () => setModalOpen(true) },
          { label: 'Refresh', onClick: () => refetch() },
        ]}
        detailTitle={selected?.name}
        onDetailClose={() => setSelected(null)}
        detailContent={selected ? (
          <div>
            <DetailKV label="Name"     value={selected.name} />
            <DetailKV label="Products" value={String(selected.product_count ?? 0)} />
          </div>
        ) : null}
      >
        {error ? (
          <div style={{ padding: 16, color: 'var(--color-error)', fontSize: 12 }}>
            Could not load categories.{' '}
            <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>Retry</button>
          </div>
        ) : (
          <DataTable
            columns={cols}
            rows={Array.isArray(data) ? data : []}
            rowKey={r => r.id}
            loading={loading}
            selectedId={selected?.id}
            onSelect={row => setSelected(row)}
            emptyMessage="No categories found"
          />
        )}
      </PageLayout>
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New Category"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving}>Create</Button>
          </>
        }>
        <Input label="Category Name" value={name} onChange={e => setName(e.target.value)} autoFocus />
      </Modal>
    </>
  );
}
