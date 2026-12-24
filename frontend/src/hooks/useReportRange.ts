import { useMemo, useState } from 'react';
import { type DatePreset, type DateRange, resolveRange, previousRange } from '@dawlance/shared';
import { localToday } from '@/utils/format.js';

export interface ReportFilters {
  preset: DatePreset;
  range: DateRange;
  prev: DateRange;
  productId: string;
  categoryId: string;
}

/** Shared state for the date-chip bar + product/category filter used on dashboard and reports. */
export function useReportFilters(initial: DatePreset = 'last7') {
  const [preset, setPreset] = useState<DatePreset>(initial);
  const [custom, setCustom] = useState<{ from: string; to: string }>(() => {
    const t = localToday();
    return { from: t, to: t };
  });
  const [productId, setProductId] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const range = useMemo(() => resolveRange(preset, localToday(), custom), [preset, custom]);
  const prev = useMemo(() => previousRange(range), [range]);

  /** Query string fragment: from/to plus optional product/category. */
  const qs = (r: DateRange = range, extra = ''): string => {
    const p = new URLSearchParams({ from: r.from, to: r.to });
    if (productId) p.set('productId', productId);
    if (categoryId) p.set('categoryId', categoryId);
    return `${p.toString()}${extra ? `&${extra}` : ''}`;
  };

  return { preset, setPreset, custom, setCustom, range, prev, productId, setProductId, categoryId, setCategoryId, qs };
}

export type ReportFilterState = ReturnType<typeof useReportFilters>;
