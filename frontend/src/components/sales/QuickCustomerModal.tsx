import { useState } from 'react';
import { Modal } from '@/components/base/Modal.js';
import { Button } from '@/components/base/Button.js';
import { Input } from '@/components/base/Input.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';

export interface NewCustomer { id: string; full_name: string; phone: string; balance: number; customer_code: string }

/**
 * Add a customer without leaving the sale: on save the new customer is handed straight back, so the invoice carries on
 * with them selected. Name and phone are required (the phone is how a customer is found again and must be unique).
 */
export function QuickCustomerModal({ open, onClose, onCreated, initialName = '' }: {
  open: boolean; onClose: () => void; onCreated: (c: NewCustomer) => void; initialName?: string;
}) {
  const api = useApi();
  const { addToast } = useToast();
  const [form, setForm] = useState({ name: initialName, phone: '', cnic: '', address: '' });
  const [busy, setBusy] = useState(false);
  // One id per customer being added: a double tap or a retried request creates them once.
  const [attemptId, setAttemptId] = useState(() => crypto.randomUUID());

  async function save() {
    const name = form.name.trim(); const phone = form.phone.trim(); const cnic = form.cnic.replace(/\D/g, '');
    if (!name) { addToast('error', 'Enter the customer name'); return; }
    if (!phone) { addToast('error', 'Enter the phone number'); return; }
    if (cnic && cnic.length !== 13) { addToast('error', 'CNIC must be 13 digits, or leave it empty'); return; }
    setBusy(true);
    try {
      const r = await api.post<{ id: string; customerCode: string }>('/api/customers', {
        id: attemptId, fullName: name, phone, cnic: cnic || undefined, address: form.address.trim() || undefined,
      });
      addToast('success', `${name} added`);
      setForm({ name: '', phone: '', cnic: '', address: '' });
      setAttemptId(crypto.randomUUID());
      onCreated({ id: r.id, full_name: name, phone, balance: 0, customer_code: r.customerCode });
    } catch { /* the api layer shows why (e.g. that phone number already belongs to a customer) */ } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="New Customer"
      footer={<><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save and use'}</Button></>}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Input label="Full name *" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} autoFocus />
        <Input label="Phone *" inputMode="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
        <Input label="CNIC (optional)" inputMode="numeric" value={form.cnic} onChange={e => setForm({ ...form, cnic: e.target.value })} />
        <Input label="Address (optional)" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} />
      </div>
    </Modal>
  );
}
