import { useState, useMemo } from 'react';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { Button } from '@/components/base/Button.js';
import { Badge } from '@/components/base/Badge.js';
import { Input } from '@/components/base/Input.js';
import { Select } from '@/components/base/Select.js';
import { Modal } from '@/components/base/Modal.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { formatDate } from '@/utils/format.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';

interface Transfer { id: string; transfer_no: string; from_branch: string | null; to_branch: string | null; sent_at: string; status: string; item_count: number; }

const TREE: TreeGroup[] = [
  { key: 'status', label: 'Status', items: [
    { key: 'all',        label: 'All Transfers' },
    { key: 'in_transit', label: 'In Transit' },
    { key: 'received',   label: 'Received' },
  ]},
];

export function TransferListPage() {
  const api = useApi();
  const { addToast } = useToast();
  const [treeFilter, setTreeFilter] = useState('all');
  const [selected, setSelected] = useState<Transfer | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({ to_branch_id: '', notes: '' });
  const [loading, setLoading] = useState(false);

  const { data, loading: fetching, refetch } = useQuery<Transfer[]>('/api/transfers');

  const rows = useMemo(() => {
    let list = Array.isArray(data) ? data : [];
    if (treeFilter !== 'all') list = list.filter(t => t.status === treeFilter);
    return list;
  }, [data, treeFilter]);

  async function handleCreate() {
    setLoading(true);
    try {
      await api.post('/api/transfers', form);
      addToast('success', 'Transfer created');
      setModalOpen(false);
      refetch();
    } catch {
      addToast('error', 'Failed to create transfer');
    } finally { setLoading(false); }
  }

  const cols: Column<Transfer>[] = [
    { key: 'no',    header: 'Transfer No', width: 140, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.transfer_no}</span>, sortable: true },
    { key: 'from',  header: 'From',        width: 110, render: r => r.from_branch ?? '--' },
    { key: 'to',    header: 'To',          width: 110, render: r => r.to_branch ?? '--' },
    { key: 'date',  header: 'Sent',        width: 90,  render: r => formatDate(r.sent_at), sortable: true },
    { key: 'items', header: 'Items',       width: 50,  render: r => r.item_count },
    { key: 'status', header: 'Status',     width: 80,  render: r => <Badge variant={r.status === 'received' ? 'success' : 'warning'}>{r.status}</Badge>, sortable: true },
  ];

  return (
    <>
      <PageLayout
        actions={[
          { label: '+ New Transfer', primary: true, onClick: () => setModalOpen(true) },
          { label: 'Refresh', onClick: () => refetch() },
        ]}
        treeGroups={TREE}
        treeSelected={treeFilter}
        onTreeSelect={setTreeFilter}
        detailTitle={selected?.transfer_no}
        onDetailClose={() => setSelected(null)}
        detailContent={selected ? (
          <div>
            <DetailKV label="Transfer No" value={selected.transfer_no} />
            <DetailKV label="From"        value={selected.from_branch ?? '--'} />
            <DetailKV label="To"          value={selected.to_branch ?? '--'} />
            <DetailKV label="Sent"        value={formatDate(selected.sent_at)} />
            <DetailKV label="Items"       value={selected.item_count} />
            <DetailKV label="Status"      value={<Badge variant={selected.status === 'received' ? 'success' : 'warning'}>{selected.status}</Badge>} />
          </div>
        ) : null}
      >
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={r => r.id}
          loading={fetching}
          selectedId={selected?.id}
          onSelect={row => setSelected(row)}
          emptyMessage="No transfers found"
        />
      </PageLayout>
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="New Transfer"
        footer={<><Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button><Button onClick={handleCreate} disabled={loading}>Create</Button></>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <Select label="Destination Branch" value={form.to_branch_id} onChange={e => setForm(f => ({ ...f, to_branch_id: e.target.value }))}>
            <option value="">Select branch...</option>
          </Select>
          <Input label="Notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>
      </Modal>
    </>
  );
}
