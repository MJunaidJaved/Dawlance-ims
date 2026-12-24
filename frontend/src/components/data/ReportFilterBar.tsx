import { DATE_PRESETS, type DatePreset } from '@dawlance/shared';
import { useQuery } from '@/hooks/useQuery.js';
import type { ReportFilterState } from '@/hooks/useReportRange.js';
import { formatDate } from '@/utils/format.js';
import styles from './ReportFilterBar.module.css';

interface Named { id: string; name: string; model_code?: string }

/** Date chips + custom range + optional product/category filter, one row above the charts. */
export function ReportFilterBar({ f, showProduct = true }: { f: ReportFilterState; showProduct?: boolean }) {
  const { data: categories } = useQuery<Named[]>(showProduct ? '/api/categories' : null);
  const { data: products } = useQuery<Named[]>(showProduct ? '/api/products' : null);
  const cats = Array.isArray(categories) ? categories : [];
  const prods = (Array.isArray(products) ? products : []).filter(p => p && p.id);

  return (
    <div className={styles.bar}>
      <div className={styles.chips} role="group" aria-label="Date range">
        {DATE_PRESETS.map(p => (
          <button key={p.key} type="button"
            className={`${styles.chip} ${f.preset === p.key ? styles.active : ''}`}
            aria-pressed={f.preset === p.key}
            onClick={() => f.setPreset(p.key as DatePreset)}>{p.label}</button>
        ))}
      </div>
      {f.preset === 'custom' && (
        <div className={styles.custom}>
          <input type="date" value={f.custom.from} max={f.custom.to}
            onChange={e => e.target.value && f.setCustom({ ...f.custom, from: e.target.value })} aria-label="From date" />
          <span>to</span>
          <input type="date" value={f.custom.to} min={f.custom.from}
            onChange={e => e.target.value && f.setCustom({ ...f.custom, to: e.target.value })} aria-label="To date" />
        </div>
      )}
      {showProduct && (
        <div className={styles.filters}>
          <select value={f.categoryId} onChange={e => f.setCategoryId(e.target.value)} aria-label="Category">
            <option value="">All categories</option>
            {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={f.productId} onChange={e => f.setProductId(e.target.value)} aria-label="Product">
            <option value="">All products</option>
            {prods.map(p => <option key={p.id} value={p.id}>{p.model_code ? `${p.model_code} — ` : ''}{p.name}</option>)}
          </select>
        </div>
      )}
      <div className={styles.summary}>
        {f.range.from === f.range.to ? formatDate(f.range.from) : `${formatDate(f.range.from)} – ${formatDate(f.range.to)}`}
      </div>
    </div>
  );
}
