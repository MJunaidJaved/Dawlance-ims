import { useParams, useNavigate } from 'react-router-dom';
import { FormLayout, DetailKV } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { StatCard } from '@/components/data/StatCard.js';
import { formatDate } from '@/utils/format.js';
import { useQuery } from '@/hooks/useQuery.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';
import { useState } from 'react';
import ReceiptModal from '@/components/receipt/ReceiptModal.js';
import type { ReceiptData } from '@/components/receipt/Receipt.js';

interface SaleItem { id: string; product_name: string; model_code: string; serial_no?: string; quantity: number; unit_sale_price: number; line_total: number; }
interface Sale { id: string; sale_no: string; customer_name: string; sale_type: string; sale_date: string; total_payable: number; balance: number; items: SaleItem[]; }

const SALE_TYPE_BADGE: Record<string, 'success' | 'info' | 'warning'> = { cash: 'success', credit: 'info', installment: 'warning' };

export function SaleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, loading } = useQuery<Sale>(id ? `/api/sales/${id}` : null);
  const sale = data;
  const [showReceipt, setShowReceipt] = useState(false);

  const itemCols: Column<SaleItem>[] = [
    { key: 'model',  header: 'Model',      width: 90,  render: r => r.model_code },
    { key: 'name',   header: 'Product',               render: r => r.product_name },
    { key: 'serial', header: 'Serial',     width: 100, render: r => r.serial_no ?? '--' },
    { key: 'qty',    header: 'Qty',        width: 50,  render: r => r.quantity },
    { key: 'price',  header: 'Unit Price', width: 110, render: r => <MoneyDisplay amount={r.unit_sale_price} />, align: 'right' },
    { key: 'total',  header: 'Line Total', width: 110, render: r => <MoneyDisplay amount={r.line_total} />, align: 'right' },
  ];

  if (loading || !sale) {
    return (
      <FormLayout actions={[{ label: 'Back', onClick: () => navigate('/sales') }]}>
        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-gray-500)' }}>
          {loading ? 'Loading sale...' : 'Sale not found'}
        </div>
      </FormLayout>
    );
  }

  return (
    <FormLayout
      actions={[
        { label: 'Back',           onClick: () => navigate('/sales') },
        { label: 'Record Payment', primary: true, onClick: () => navigate(`/payments?saleId=${id}`) },
        { label: 'Print Receipt',  onClick: () => setShowReceipt(true) },
      ]}
    >
      <div style={{ display: 'flex', gap: '12px', marginBottom: '12px' }}>
        <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: '10px', minWidth: '220px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '1px 0' }}>
            <DetailKV label="Sale No"   value={sale.sale_no} />
            <DetailKV label="Customer"  value={sale.customer_name} />
            <DetailKV label="Date"      value={formatDate(sale.sale_date)} />
            <DetailKV label="Type"      value={<Badge variant={SALE_TYPE_BADGE[sale.sale_type] ?? 'default'}>{SALE_TYPE_LABELS[sale.sale_type as keyof typeof SALE_TYPE_LABELS] ?? sale.sale_type}</Badge>} />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', flex: 1, alignContent: 'start' }}>
          <StatCard label="Total Payable"       value={<MoneyDisplay amount={sale.total_payable} size="kpi" />} />
          <StatCard label="Outstanding Balance" value={<MoneyDisplay amount={sale.balance} size="kpi" color={sale.balance > 0 ? 'owed' : 'default'} />} accent={sale.balance > 0 ? 'primary' : 'success'} />
          <StatCard label="Items"               value={sale.items.length} />
        </div>
      </div>
      <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)' }}>
        <div style={{ padding: '6px 10px', borderBottom: '1px solid var(--color-gray-200)', fontSize: '11px', fontWeight: 700, color: 'var(--color-gray-500)' }}>
          Items
        </div>
        <DataTable columns={itemCols} rows={sale.items} rowKey={r => r.id} />
      </div>

      <ReceiptModal
        open={showReceipt}
        onClose={() => setShowReceipt(false)}
        data={sale ? {
          saleNo: sale.sale_no,
          saleDate: sale.sale_date,
          customerName: sale.customer_name,
          saleType: sale.sale_type,
          items: sale.items.map(i => ({
            product_name: i.product_name,
            model_code: i.model_code,
            quantity: i.quantity,
            unit_sale_price: i.unit_sale_price,
            line_total: i.line_total,
            serial_no: i.serial_no,
          })),
          totalPayable: sale.total_payable,
          balance: sale.balance,
          amountPaid: sale.total_payable - sale.balance,
        } : null}
      />
    </FormLayout>
  );
}
