import { paisaToDecimal, sumPaisa } from '@dawlance/shared';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { ReportTable, type ReportColumn } from '@/components/data/ReportTable.js';
import { useQuery } from '@/hooks/useQuery.js';
import type { ReportFilterState } from '@/hooks/useReportRange.js';
import { SALE_TYPE_LABELS } from '@/config/index.js';
import { formatDate, formatMoney } from '@/utils/format.js';

interface SalesRow { id: string; sale_no: string; sale_type: string; sale_date: string; total_payable: number; customer_name: string | null; amount_paid: number; balance: number }
interface StockRow { product_id: string; model_code: string; name: string; qty_on_hand: number }

const dec = paisaToDecimal;

export function SalesListView({ f }: { f: ReportFilterState }) {
  const { data, loading } = useQuery<SalesRow[]>(`/api/reports/sales?from=${f.range.from}&to=${f.range.to}`);
  const rows = Array.isArray(data) ? data : [];
  const t = sumPaisa(rows.map(r => r.total_payable)), p = sumPaisa(rows.map(r => r.amount_paid)), b = sumPaisa(rows.map(r => r.balance));
  const cols: ReportColumn<SalesRow>[] = [
    { key: 'no', header: 'Sale no', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.sale_no}</span>, csv: r => r.sale_no, footer: 'Total', footerCsv: 'TOTAL' },
    { key: 'd', header: 'Date', render: r => formatDate(r.sale_date), csv: r => r.sale_date },
    { key: 'c', header: 'Customer', render: r => r.customer_name ?? 'Walk-in', csv: r => r.customer_name ?? 'Walk-in' },
    { key: 't', header: 'Type', render: r => <Badge variant="default">{SALE_TYPE_LABELS[r.sale_type as keyof typeof SALE_TYPE_LABELS] ?? r.sale_type}</Badge>, csv: r => r.sale_type },
    { key: 'a', header: 'Total', align: 'right', render: r => <MoneyDisplay amount={r.total_payable} />, csv: r => dec(r.total_payable), footer: formatMoney(t), footerCsv: dec(t) },
    { key: 'p', header: 'Paid', align: 'right', render: r => <MoneyDisplay amount={r.amount_paid} />, csv: r => dec(r.amount_paid), footer: formatMoney(p), footerCsv: dec(p) },
    { key: 'b', header: 'Balance', align: 'right', render: r => r.balance > 0 ? <MoneyDisplay amount={r.balance} color="owed" /> : 'Paid', csv: r => dec(r.balance), footer: formatMoney(b), footerCsv: dec(b) },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.id} loading={loading} filename={`Sales_${f.range.from}_to_${f.range.to}`} />;
}

export function StockOnHandView({ f }: { f: ReportFilterState }) {
  void f;
  const { data, loading } = useQuery<StockRow[]>('/api/reports/stock-on-hand');
  const rows = Array.isArray(data) ? data : [];
  const cols: ReportColumn<StockRow>[] = [
    { key: 'm', header: 'Model', render: r => <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.model_code}</span>, csv: r => r.model_code },
    { key: 'n', header: 'Product', render: r => r.name, csv: r => r.name },
    { key: 'q', header: 'On hand', align: 'right', render: r => <b style={{ color: r.qty_on_hand <= 0 ? 'var(--color-error)' : r.qty_on_hand <= 5 ? 'var(--color-warning)' : 'inherit' }}>{r.qty_on_hand}</b>, csv: r => r.qty_on_hand },
  ];
  return <ReportTable columns={cols} rows={rows} rowKey={r => r.product_id} loading={loading} filename="Stock_On_Hand" />;
}
