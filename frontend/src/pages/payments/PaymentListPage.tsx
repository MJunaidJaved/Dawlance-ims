import { useState, useMemo } from 'react';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { DataTable, type Column, type ContextAction } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { Button } from '@/components/base/Button.js';
import { Modal } from '@/components/base/Modal.js';
import { Select } from '@/components/base/Select.js';
import { Input } from '@/components/base/Input.js';
import { formatDate } from '@/utils/format.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';
import { printPaymentReceipt } from '@/components/receipt/printPaymentReceipt.js';
import { ReceivePaymentModal } from '@/components/payments/ReceivePaymentModal.js';
import { usePermission } from '@/hooks/usePermission.js';

interface Payment {
  id: string; receipt_no: string; customer_name: string | null; method: string;
  amount: number; received_at: string; needs_verification: number; verified: number;
  purpose: string;
}

const TREE: TreeGroup[] = [
  { key: 'filter', label: 'Filter', items: [
    { key: 'all',               label: 'All Payments' },
    { key: 'pending-verify',    label: 'Pending Verification' },
    { key: 'verified',          label: 'Verified' },
    { key: 'cash',              label: 'Cash Only' },
  ]},
];

export function PaymentListPage() {
  const api = useApi();
  const { addToast } = useToast();
  const [treeFilter, setTreeFilter] = useState('all');
  const [selected, setSelected] = useState<Payment | null>(null);
  const [verifyId, setVerifyId] = useState<string | null>(null);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [verifyStatus, setVerifyStatus] = useState<'verified' | 'rejected'>('verified');
  const [saving, setSaving] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const canReceive = usePermission('payment.create');

  const { data, loading, refetch } = useQuery<Payment[]>('/api/payments');

  const rows = useMemo(() => {
    let list = Array.isArray(data) ? data : [];
    if (treeFilter === 'pending-verify') list = list.filter(p => p.needs_verification && !p.verified);
    else if (treeFilter === 'verified') list = list.filter(p => p.verified);
    else if (treeFilter === 'cash') list = list.filter(p => p.method === 'cash');
    return list;
  }, [data, treeFilter]);

  async function handleVerify() {
    if (!verifyId) return;
    setSaving(true);
    try {
      await api.post(`/api/payments/${verifyId}/verify`, { decision: verifyStatus, reason: verifyNotes || undefined });
      addToast('success', `Payment ${verifyStatus}`);
      setVerifyId(null);
      setVerifyNotes('');
      refetch();
    } catch {
      addToast('error', 'Verification failed');
    } finally { setSaving(false); }
  }

  const cols: Column<Payment>[] = [
    { key: 'no',       header: 'Receipt No', width: 140, render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.receipt_no}</span>, sortable: true },
    { key: 'customer', header: 'Customer',   width: 160, render: r => <span style={{ fontSize: 14, fontWeight: 500 }}>{r.customer_name ?? '—'}</span>, sortable: true },
    { key: 'purpose',  header: 'Purpose',    width: 100, render: r => <span style={{ fontSize: 13, textTransform: 'capitalize' }}>{r.purpose}</span> },
    { key: 'method',   header: 'Method',     width: 100, render: r => <Badge variant="info">{r.method}</Badge> },
    { key: 'amount',   header: 'Amount',     width: 120, render: r => <MoneyDisplay amount={r.amount} color="paid" />, align: 'right', sortable: true },
    { key: 'date',     header: 'Date',       width: 110, render: r => <span style={{ fontSize: 13 }}>{formatDate(r.received_at)}</span>, sortable: true },
    { key: 'status',   header: 'Status',     width: 90,  render: r => r.needs_verification
      ? (r.verified ? <Badge variant="success">Verified</Badge> : <Badge variant="warning">Pending</Badge>)
      : <Badge variant="success">Cash</Badge> },
  ];

  const contextActions: ContextAction<Payment>[] = [
    { label: 'Verify', onClick: p => setVerifyId(p.id) },
    { label: 'Print Receipt', onClick: p => printPaymentReceipt(p) },
  ];

  return (
    <>
      <PageLayout
        actions={[
          ...(canReceive ? [{ label: '+ Receive Payment', primary: true, onClick: () => setReceiveOpen(true) }] : []),
          { label: 'Verify', disabled: !selected || !selected.needs_verification || !!selected.verified, onClick: () => selected && setVerifyId(selected.id) },
          { label: 'Print Receipt', disabled: !selected, onClick: () => selected && printPaymentReceipt(selected) },
          { label: 'Refresh', onClick: () => refetch() },
        ]}
        treeGroups={TREE}
        treeSelected={treeFilter}
        onTreeSelect={setTreeFilter}
        detailTitle={selected ? selected.receipt_no : undefined}
        onDetailClose={() => setSelected(null)}
        detailContent={selected ? (
          <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '1px 0' }}>
            <DetailKV label="Receipt No" value={selected.receipt_no} />
            <DetailKV label="Customer" value={selected.customer_name ?? '—'} />
            <DetailKV label="Purpose" value={selected.purpose} />
            <DetailKV label="Method" value={selected.method} />
            <DetailKV label="Amount" value={<MoneyDisplay amount={selected.amount} />} />
            <DetailKV label="Date" value={formatDate(selected.received_at)} />
            <DetailKV label="Status" value={selected.verified ? <Badge variant="success">Verified</Badge> : <Badge variant="warning">Pending</Badge>} />
          </div>
        ) : null}
      >
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={r => r.id}
          loading={loading}
          selectedId={selected?.id}
          onSelect={row => setSelected(row)}
          contextActions={contextActions}
          emptyMessage="No payments found"
        />
      </PageLayout>

      <ReceivePaymentModal open={receiveOpen} onClose={() => setReceiveOpen(false)} onDone={refetch} />

      <Modal
        open={verifyId != null}
        onClose={() => setVerifyId(null)}
        title="Verify Payment"
        footer={
          <>
            <Button variant="secondary" onClick={() => setVerifyId(null)}>Cancel</Button>
            <Button variant={verifyStatus === 'verified' ? 'primary' : 'danger'} onClick={handleVerify} disabled={saving}>
              {saving ? 'Saving...' : verifyStatus === 'verified' ? 'Approve' : 'Reject'}
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <Select label="Decision" value={verifyStatus} onChange={e => setVerifyStatus(e.target.value as typeof verifyStatus)}>
            <option value="verified">Verified — payment confirmed</option>
            <option value="rejected">Rejected — payment not received</option>
          </Select>
          <Input label="Notes" value={verifyNotes} onChange={e => setVerifyNotes(e.target.value)} placeholder="Optional notes..." />
        </div>
      </Modal>
    </>
  );
}
