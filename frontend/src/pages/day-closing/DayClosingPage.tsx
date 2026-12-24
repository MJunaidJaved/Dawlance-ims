import { useState } from 'react';
import { paisa, parseRupeesToPaisa, sumPaisa } from '@dawlance/shared';
import { FormLayout } from '@/components/shell/PageLayout.js';
import { Badge } from '@/components/base/Badge.js';
import { Input } from '@/components/base/Input.js';
import { StatCard } from '@/components/data/StatCard.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { useApi } from '@/hooks/useApi.js';
import { useToast } from '@/hooks/useToast.js';
import { usePermission } from '@/hooks/usePermission.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { ClosingHistoryView } from '@/pages/reports/reportViews.js';
import { formatMoney, localToday } from '@/utils/format.js';
import type { Overview } from '@/types/analytics.js';

interface CashPosition { cash_in: number; expenses_cash: number; supplier_cash: number; refunds_cash: number }

export function DayClosingPage() {
  const api = useApi();
  const { addToast } = useToast();
  const canClose = usePermission('closing.create');
  const today = localToday();
  const f = useReportFilters('today');
  const [opening, setOpening] = useState('0');
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const { data: ov, loading: ovLoading } = useQuery<Overview>(`/api/analytics/overview?from=${today}&to=${today}`, 15_000);
  const { data: cash, loading: cashLoading, refetch } = useQuery<CashPosition>(`/api/analytics/cash-position?date=${today}`, 0);

  const cashIn = cash?.cash_in ?? 0;
  const cashOut = sumPaisa([cash?.expenses_cash ?? 0, cash?.supplier_cash ?? 0, cash?.refunds_cash ?? 0]);
  const openingPaisa = parseRupeesToPaisa(opening);
  const countedPaisa = parseRupeesToPaisa(counted);
  const expected = openingPaisa === null ? null : sumPaisa([openingPaisa, cashIn, -cashOut]);
  const difference = expected !== null && countedPaisa !== null ? sumPaisa([countedPaisa, -expected]) : null;

  async function handleClose() {
    if (openingPaisa === null || countedPaisa === null) { addToast('error', 'Enter the opening cash and the cash you counted'); return; }
    if (difference !== 0 && note.trim().length < 3) { addToast('error', 'The count does not match. Write a short explanation first.'); return; }
    if (!window.confirm(`Close ${today}? This locks the day's cash count.`)) return;
    setSaving(true);
    try {
      await api.post('/api/closings', {
        businessDate: today,
        openingCash: paisa(openingPaisa),
        systemCashIn: paisa(cashIn),
        systemCashOut: paisa(cashOut),
        countedCash: paisa(countedPaisa),
        explanation: note.trim() || undefined,
      });
      addToast('success', 'Day closed');
      setCounted(''); setNote('');
      refetch();
    } catch { /* api layer shows the reason (e.g. already closed) */ } finally { setSaving(false); }
  }

  const collected = (ov?.collections ?? []).reduce((s, r) => sumPaisa([s, r.amount]), 0);

  return (
    <FormLayout actions={canClose ? [{ label: saving ? 'Closing…' : 'Close Day', primary: true, disabled: saving || difference === null, onClick: handleClose }] : []}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginBottom: 12 }}>
        <StatCard loading={ovLoading} label="Sales today" value={<MoneyDisplay amount={ov?.totals.revenue ?? 0} size="kpi" />} footer={`${ov?.totals.sales_count ?? 0} sales`} />
        <StatCard loading={ovLoading} label="Collected today (all methods)" accent="success" value={<MoneyDisplay amount={collected} size="kpi" />} />
        <StatCard loading={ovLoading} label="Awaiting verification" accent="warning" value={String(ov?.pending.pending_count ?? 0)} footer="Not counted until verified" />
      </div>

      <div style={{ background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', padding: 14, maxWidth: 460, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-gray-600)' }}>Cash count for {today}</div>
        <Row label="Cash received today" value={cashIn} loading={cashLoading} />
        <Row label="Cash paid out (expenses, suppliers, refunds)" value={cashOut} loading={cashLoading} negative />
        <Input label="Opening cash in drawer (Rs)" inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value)} error={openingPaisa === null ? 'Enter an amount' : undefined} />
        <Row label="Cash that should be in the drawer" value={expected ?? 0} loading={cashLoading} bold />
        <Input label="Cash actually counted (Rs)" inputMode="decimal" value={counted} onChange={e => setCounted(e.target.value)} disabled={!canClose} />
        {difference !== null && (
          <div style={{ fontSize: 13 }}>
            {difference === 0 ? <Badge variant="success">Balanced</Badge>
              : <><Badge variant={difference < 0 ? 'error' : 'warning'}>{difference < 0 ? 'Short' : 'Over'}</Badge> <b>{formatMoney(Math.abs(difference))}</b></>}
          </div>
        )}
        {difference !== null && difference !== 0 && <Input label="Explanation (required)" value={note} onChange={e => setNote(e.target.value)} />}
        {!canClose && <div style={{ fontSize: 12, color: 'var(--color-gray-400)' }}>You need closing permission to close the day.</div>}
      </div>

      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Closing history</div>
        <ClosingHistoryView f={f} />
      </div>
    </FormLayout>
  );
}

function Row({ label, value, loading, negative, bold }: { label: string; value: number; loading: boolean; negative?: boolean; bold?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: bold ? 700 : 400 }}>
      <span>{label}</span>
      <span>{loading ? '…' : <MoneyDisplay amount={value} color={negative ? 'owed' : 'default'} />}</span>
    </div>
  );
}
