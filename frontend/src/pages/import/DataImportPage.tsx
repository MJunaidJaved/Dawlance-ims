import { useState } from 'react';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Select } from '@/components/base/Select.js';
import { Badge } from '@/components/base/Badge.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';

type ImportType = 'customers' | 'products' | 'opening_balances';
type ImportStatus = 'idle' | 'validating' | 'done' | 'error';

export function DataImportPage() {
  const api = useApi();
  const { addToast } = useToast();
  const [importType, setImportType] = useState<ImportType>('customers');
  const [status, setStatus] = useState<ImportStatus>('idle');
  const [result, setResult] = useState<{ imported: number; skipped: number; errors: string[] } | null>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatus('validating');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('type', importType);
      const res = await api.post<typeof result>('/api/imports', formData);
      setResult(res ?? null);
      setStatus('done');
      addToast('success', `Import complete: ${res?.imported ?? 0} records`);
    } catch {
      setStatus('error');
      addToast('error', 'Import failed -- check file format');
    }
    e.target.value = '';
  }

  return (
    <FormLayout actions={[]}>
      <div style={{ display: 'flex', gap: '16px' }}>
        <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '12px', width: '340px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-gray-500)', marginBottom: '4px' }}>Import Configuration</div>
          <Select label="Import Type" value={importType} onChange={e => setImportType(e.target.value as ImportType)}>
            <option value="customers">Customers</option>
            <option value="products">Products</option>
            <option value="opening_balances">Opening Balances</option>
          </Select>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--color-gray-500)', marginBottom: '4px' }}>CSV File</div>
            <input type="file" accept=".csv" onChange={handleUpload} disabled={status === 'validating'}
              style={{ fontSize: '12px', color: 'var(--color-gray-700)' }} />
          </div>
          {status === 'validating' && <Badge variant="info">Processing...</Badge>}
          {status === 'done' && result && (
            <div style={{ fontSize: '12px', padding: '8px', background: 'var(--color-success-light)', border: '1px solid var(--color-success)' }}>
              <div><strong>Import complete</strong></div>
              <div>Imported: {result.imported}</div>
              <div>Skipped: {result.skipped}</div>
              {result.errors.length > 0 && <div style={{ color: 'var(--color-primary)' }}>Errors: {result.errors.join(', ')}</div>}
            </div>
          )}
        </div>
        <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '12px', flex: 1 }}>
          <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--color-gray-500)', marginBottom: '8px' }}>Format Guide</div>
          <div style={{ fontSize: '12px', color: 'var(--color-gray-600)', lineHeight: 1.75 }}>
            <strong>Customers CSV columns:</strong> full_name, phone, cnic, address, credit_limit_rs<br />
            <strong>Products CSV columns:</strong> model_code, name, category, cash_price_rs, cost_price_rs, is_serialized<br />
            <strong>Opening Balances:</strong> customer_code_or_phone, balance_rs, date
          </div>
        </div>
      </div>
    </FormLayout>
  );
}
