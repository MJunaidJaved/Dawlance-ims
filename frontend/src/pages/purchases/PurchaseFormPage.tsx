import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Input } from '@/components/base/Input.js';
import { Select } from '@/components/base/Select.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';

export function PurchaseFormPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();
  const [form, setForm] = useState({ supplier_id: '', purchase_date: new Date().toISOString().slice(0, 10), notes: '' });
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.supplier_id) return;
    setLoading(true);
    try {
      const result = await api.post<{ id: string }>('/api/purchases', { ...form, items: [] });
      addToast('success', 'Purchase created');
      if (result) navigate(`/purchases/${result.id}`);
    } finally { setLoading(false); }
  }

  return (
    <FormLayout
      actions={[
        { label: 'Cancel', onClick: () => navigate('/purchases') },
        { label: loading ? 'Creating...' : 'Create Purchase', primary: true, disabled: loading, onClick: () => {} },
      ]}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '400px', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '16px' }}>
        <Select label="Supplier" value={form.supplier_id} onChange={e => setForm(f => ({ ...f, supplier_id: e.target.value }))} required>
          <option value="">Select supplier...</option>
          <option value="sup1">Dawlance Corp</option>
          <option value="sup2">Electronics Hub</option>
        </Select>
        <Input label="Purchase Date" type="date" value={form.purchase_date} onChange={e => setForm(f => ({ ...f, purchase_date: e.target.value }))} />
        <Input label="Notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        <button type="submit" style={{ display: 'none' }} />
      </form>
    </FormLayout>
  );
}
