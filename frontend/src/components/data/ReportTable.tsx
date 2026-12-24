import type { ReactNode } from 'react';
import { type CsvColumn, toCsv } from '@dawlance/shared';
import { Button } from '@/components/base/Button.js';
import { downloadText } from '@/utils/format.js';
import styles from './ReportTable.module.css';

export interface ReportColumn<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Plain value written to CSV (money columns: pass paisaToDecimal(...)). */
  csv: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  /** Footer cell (totals row) — rendered on screen and written to CSV when `footerCsv` is given. */
  footer?: ReactNode;
  footerCsv?: string | number;
}

interface Props<T> {
  columns: ReportColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyMessage?: string;
  filename: string;
  /** Short hint shown in the table's top bar. */
  note?: ReactNode;
  maxRows?: number;
}

/** Plain responsive table with sticky header, optional totals row and CSV export of the full row set. */
export function ReportTable<T>({ columns, rows, rowKey, loading, emptyMessage = 'No data for this period', filename, note, maxRows = 500 }: Props<T>) {
  const hasFooter = columns.some(c => c.footer !== undefined);
  const shown = rows.slice(0, maxRows);

  function exportCsv() {
    const cols: CsvColumn<T | null>[] = columns.map(c => ({
      header: c.header,
      value: (r: T | null) => (r === null ? (c.footerCsv ?? '') : c.csv(r)),
    }));
    const all: (T | null)[] = hasFooter ? [...rows, null] : [...rows];
    downloadText(`${filename}.csv`, toCsv(cols, all));
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.bar}>
        <span className={styles.count}>{loading ? 'Loading…' : `${rows.length} row${rows.length === 1 ? '' : 's'}`}</span>
        {note && <span className={styles.note}>{note}</span>}
        <span style={{ flex: 1 }} />
        <Button variant="secondary" onClick={exportCsv} disabled={rows.length === 0}>Export CSV</Button>
      </div>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>{columns.map(c => <th key={c.key} style={{ textAlign: c.align ?? 'left' }}>{c.header}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={rowKey(r)}>
                {columns.map(c => <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>{c.render(r)}</td>)}
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={columns.length} className={styles.empty}>{emptyMessage}</td></tr>
            )}
          </tbody>
          {hasFooter && rows.length > 0 && (
            <tfoot>
              <tr>{columns.map(c => <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>{c.footer ?? ''}</td>)}</tr>
            </tfoot>
          )}
        </table>
      </div>
      {rows.length > maxRows && (
        <div className={styles.cap}>Showing the first {maxRows} of {rows.length} rows. Totals cover every row. Use Export CSV for the full list.</div>
      )}
    </div>
  );
}
