import { paisaToDecimal, sumPaisa } from '@dawlance/shared';
import { useNavigate } from 'react-router-dom';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { ReportFilterBar } from '@/components/data/ReportFilterBar.js';
import { ReportTable, type ReportColumn } from '@/components/data/ReportTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { formatDate, formatMoney } from '@/utils/format.js';

interface ReturnRow {
  id: string; return_no: string; return_date: string; reason: string; refund_amount: number;
  refund_method: string | null; sale_id: string; sale_no: string; customer_name: string | null;
}

export function SaleReturnsPage() {
  const navigate = useNavigate();
  const f = useReportFilters('last30');
  const { data, loading } = useQuery<ReturnRow[]>(`/api/analytics/sale-returns?from=${f.range.from}&to=${f.range.to}`);
  const rows = Array.isArray(data) ? data : [];
  const total = sumPaisa(rows.map(r => r.refund_amount));
  const cols: ReportColumn<ReturnRow>[] = [
    { key: 'n', header: 'Return no', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.return_no}</span>, csv: r => r.return_no, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'd', header: 'Date', render: r => formatDate(r.return_date), csv: r => r.return_date },
    { key: 's', header: 'Original sale', render: r => <a style={{ cursor: 'pointer', color: 'var(--color-primary)' }} onClick={() => navigate(`/sales/${r.sale_id}`)}>{r.sale_no}</a>, csv: r => r.sale_no },
    { key: 'c', header: 'Customer', render: r => r.customer_name ?? 'Walk-in', csv: r => r.customer_name },
    { key: 'r', header: 'Reason', render: r => r.reason, csv: r => r.reason },
    { key: 'm', header: 'Refund method', render: r => r.refund_method ?? '–', csv: r => r.refund_method },
    { key: 'a', header: 'Refund', align: 'right', render: r => <MoneyDisplay amount={r.refund_amount} />, csv: r => paisaToDecimal(r.refund_amount), footer: formatMoney(total), footerCsv: paisaToDecimal(total) },
  ];
  return (
    <FormLayout>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ReportFilterBar f={f} showProduct={false} />
        <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename={`Sale_Returns_${f.range.from}_to_${f.range.to}`} emptyMessage="No returns in this period" />
      </div>
    </FormLayout>
  );
}
