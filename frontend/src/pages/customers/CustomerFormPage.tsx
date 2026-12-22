import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Input } from '@/components/base/Input.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';

export function CustomerFormPage() {
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();
  const [form, setForm] = useState({ full_name: '', phone: '', cnic: '', address: '', credit_limit: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  function set(field: string, value: string) { setForm(f => ({ ...f, [field]: value })); }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.full_name.trim()) errs['full_name'] = 'Required';
    if (!form.phone.trim())     errs['phone'] = 'Required';
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setLoading(true);
    try {
      const payload = {
        ...form,
        credit_limit: form.credit_limit ? Math.round(Number(form.credit_limit) * 100) : 0,
        cnic: form.cnic.replace(/\D/g, '') || undefined,
      };
      const result = await api.post<{ id: string }>('/api/customers', payload);
      addToast('success', 'Customer created');
      if (result) navigate(`/customers/${result.id}`);
    } finally { setLoading(false); }
  }

  return (
    <FormLayout
      actions={[
        { label: 'Cancel', onClick: () => navigate('/customers') },
        { label: loading ? 'Creating...' : 'Create Customer', primary: true, disabled: loading, onClick: () => {} },
      ]}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '400px', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '16px' }}>
        <Input label="Full Name"        value={form.full_name}     onChange={e => set('full_name', e.target.value)}    error={errors['full_name']} required />
        <Input label="Phone"            value={form.phone}         onChange={e => set('phone', e.target.value)}        error={errors['phone']} placeholder="03001234567" required />
        <Input label="CNIC"             value={form.cnic}          onChange={e => set('cnic', e.target.value)}         placeholder="42101-1234567-1" />
        <Input label="Address"          value={form.address}       onChange={e => set('address', e.target.value)} />
        <Input label="Credit Limit (Rs)" type="number" value={form.credit_limit} onChange={e => set('credit_limit', e.target.value)} placeholder="0" />
        <button type="submit" style={{ display: 'none' }} />
      </form>
    </FormLayout>
  );
}
