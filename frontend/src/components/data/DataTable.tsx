import { useState, useEffect, useCallback, useRef, type ReactNode, type MouseEvent } from 'react';
import { EmptyState } from '@/components/base/EmptyState.js';
import { SkeletonRows } from '@/components/base/Skeleton.js';
import { DEFAULT_PAGE_SIZE } from '@/config/index.js';
import styles from './DataTable.module.css';

export interface Column<T> {
  key: string;
  header: string;
  width?: number;
  render: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
}

export interface ContextAction<T> {
  label: string;
  danger?: boolean;
  separator?: boolean;
  onClick: (row: T) => void;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  selectedId?: string | null;
  onSelect?: (row: T) => void;
  onDoubleClick?: (row: T) => void;
  contextActions?: ContextAction<T>[];
  pageSize?: number;
  totalRows?: number;
  page?: number;
  onPageChange?: (page: number) => void;
  emptyMessage?: string;
}

export function DataTable<T>({
  columns, rows, rowKey, loading, selectedId,
  onSelect, onDoubleClick, contextActions,
  pageSize = DEFAULT_PAGE_SIZE, totalRows, page = 1, onPageChange,
  emptyMessage,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; row: T } | null>(null);
  const resizingRef = useRef<{ key: string; startX: number; startW: number } | null>(null);
  const totalCount = totalRows ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  /* Close context menu on outside click */
  useEffect(() => {
    if (!ctxMenu) return;
    function close() { setCtxMenu(null); }
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [ctxMenu]);

  /* Column resize via mouse drag */
  const startResize = useCallback((key: string, startX: number, startW: number) => {
    resizingRef.current = { key, startX, startW };
    function onMove(e: globalThis.MouseEvent) {
      if (!resizingRef.current) return;
      const delta = e.clientX - resizingRef.current.startX;
      setColWidths(prev => ({
        ...prev,
        [resizingRef.current!.key]: Math.max(50, resizingRef.current!.startW + delta),
      }));
    }
    function onUp() {
      resizingRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  /* Sort */
  function handleSort(key: string) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
  }

  /* Context menu */
  function handleContextMenu(e: MouseEvent, row: T) {
    if (!contextActions?.length) return;
    e.preventDefault();
    setCtxMenu({ x: e.clientX, y: e.clientY, row });
  }

  /* Keyboard navigation */
  function handleKeyDown(e: React.KeyboardEvent) {
    if (!selectedId || !onSelect) return;
    const idx = rows.findIndex(r => rowKey(r) === selectedId);
    if (e.key === 'ArrowDown' && idx < rows.length - 1) { e.preventDefault(); onSelect(rows[idx + 1]); }
    if (e.key === 'ArrowUp' && idx > 0) { e.preventDefault(); onSelect(rows[idx - 1]); }
    if (e.key === 'Enter' && idx >= 0) onDoubleClick?.(rows[idx]);
  }

  /* Row count display */
  const startRow = (page - 1) * pageSize + 1;
  const endRow = Math.min(page * pageSize, totalCount);

  return (
    <div className={styles.wrapper} onKeyDown={handleKeyDown} tabIndex={0}>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <thead className={styles.thead}>
            <tr>
              {columns.map(col => {
                const w = colWidths[col.key] ?? col.width;
                return (
                  <th
                    key={col.key}
                    className={`${styles.th} ${col.sortable ? styles.thSortable : ''}`}
                    style={w ? { width: w } : undefined}
                    onClick={col.sortable ? () => handleSort(col.key) : undefined}
                  >
                    {col.header}
                    {col.sortable && (
                      <span className={`${styles.sortArrow} ${sortKey === col.key ? styles.active : ''}`}>
                        {sortKey === col.key ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
                      </span>
                    )}
                    <div
                      className={styles.resizeHandle}
                      onMouseDown={e => {
                        e.stopPropagation();
                        startResize(col.key, e.clientX, colWidths[col.key] ?? col.width ?? 100);
                      }}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns.length} style={{ padding: 0 }}>
                <SkeletonRows rows={8} cols={columns.length} />
              </td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={columns.length}>
                <EmptyState message={emptyMessage} />
              </td></tr>
            ) : (
              rows.map(row => {
                const id = rowKey(row);
                const isSelected = id === selectedId;
                return (
                  <tr
                    key={id}
                    className={`${styles.tr} ${isSelected ? styles.selected : ''}`}
                    onClick={() => onSelect?.(row)}
                    onDoubleClick={() => onDoubleClick?.(row)}
                    onContextMenu={e => handleContextMenu(e, row)}
                  >
                    {columns.map(col => (
                      <td
                        key={col.key}
                        className={`${styles.td} ${col.align === 'right' ? styles.tdRight : ''} ${col.mono ? styles.tdMono : ''}`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className={styles.footer}>
        <span>
          {totalCount === 0 ? 'No records' : `Showing ${startRow}–${endRow} of ${totalCount.toLocaleString()} records`}
        </span>
        {totalPages > 1 && (
          <div className={styles.pagination}>
            <button className={styles.pgBtn} disabled={page <= 1} onClick={() => onPageChange?.(page - 1)}>‹ Prev</button>
            <span>Page {page} of {totalPages}</span>
            <button className={styles.pgBtn} disabled={page >= totalPages} onClick={() => onPageChange?.(page + 1)}>Next ›</button>
          </div>
        )}
      </div>

      {/* Context menu */}
      {ctxMenu && (
        <div className={styles.contextMenu} style={{ left: ctxMenu.x, top: ctxMenu.y }}>
          {contextActions!.map((a, i) => (
            a.separator ? <div key={i} className={styles.contextSep} /> :
            <button
              key={i}
              className={`${styles.contextItem} ${a.danger ? styles.contextItemDanger : ''}`}
              onClick={() => { a.onClick(ctxMenu.row); setCtxMenu(null); }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
