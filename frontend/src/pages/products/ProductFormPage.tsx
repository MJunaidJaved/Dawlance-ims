import { useState, useEffect, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Input } from '@/components/base/Input.js';
import { Select } from '@/components/base/Select.js';
import { useApi } from '@/hooks/useApi.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useToast } from '@/hooks/useToast.js';

interface Category { id: string; name: string; }
interface ProductData {
  model_code: string; name: string; category_id: string;
  cash_price: number; cost_price: number; is_serialized: number; is_active: number;
}

export function ProductFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = id !== undefined && id !== 'new';
  const navigate = useNavigate();
  const api = useApi();
  const { addToast } = useToast();

  const [form, setForm] = useState({ model_code: '', name: '', category_id: '', cash_price: '', cost_price: '', is_serialized: '1' });
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const { data: categories } = useQuery<Category[]>('/api/categories');
  const { data: existing } = useQuery<ProductData>(isEdit ? `/api/products/${id}` : null);

  useEffect(() => {
    if (existing) {
      setForm({
        model_code: existing.model_code,
        name: existing.name,
        category_id: existing.category_id ?? '',
        cash_price: String(existing.cash_price / 100),
        cost_price: String(existing.cost_price / 100),
        is_serialized: String(existing.is_serialized),
      });
    }
  }, [existing]);

  function set(field: string, value: string) { setForm(f => ({ ...f, [field]: value })); }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.model_code) errs['model_code'] = 'Required';
    if (!form.name) errs['name'] = 'Required';
    if (!form.cash_price || isNaN(Number(form.cash_price))) errs['cash_price'] = 'Enter a valid price in rupees';
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setLoading(true);
    try {
      const payload = {
        ...form,
        cash_price: Math.round(Number(form.cash_price) * 100),
        cost_price: Math.round(Number(form.cost_price) * 100),
        is_serialized: form.is_serialized === '1',
      };
      if (isEdit) { await api.put(`/api/products/${id}`, payload); }
      else { await api.post('/api/products', payload); }
      addToast('success', isEdit ? 'Product updated' : 'Product created');
      navigate('/products');
    } finally { setLoading(false); }
  }

  return (
    <FormLayout
      actions={[
        { label: 'Cancel', onClick: () => navigate('/products') },
        { label: loading ? 'Saving...' : isEdit ? 'Update Product' : 'Create Product', primary: true, disabled: loading, onClick: () => {} },
      ]}
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxWidth: '400px', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '16px' }}>
        <Input label="Model Code"      value={form.model_code} onChange={e => set('model_code', e.target.value)} error={errors['model_code']} />
        <Input label="Name"            value={form.name}       onChange={e => set('name', e.target.value)}       error={errors['name']} />
        <Select label="Category"       value={form.category_id} onChange={e => set('category_id', e.target.value)}>
          <option value="">Select category...</option>
          {(Array.isArray(categories) ? categories : []).map(cat => (
            <option key={cat.id} value={cat.id}>{cat.name}</option>
          ))}
        </Select>
        <Input label="Cash Price (Rs)" type="number" value={form.cash_price}  onChange={e => set('cash_price', e.target.value)}  error={errors['cash_price']} />
        <Input label="Cost Price (Rs)" type="number" value={form.cost_price}  onChange={e => set('cost_price', e.target.value)} />
        <Select label="Serialized"     value={form.is_serialized} onChange={e => set('is_serialized', e.target.value)}>
          <option value="1">Yes -- track serial numbers</option>
          <option value="0">No -- track by quantity</option>
        </Select>
        <button type="submit" style={{ display: 'none' }} />
      </form>
    </FormLayout>
  );
}
