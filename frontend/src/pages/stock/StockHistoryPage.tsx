import { useState } from 'react';
import { PageLayout } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { ReportFilterBar } from '@/components/data/ReportFilterBar.js';
import { useReportFilters } from '@/hooks/useReportRange.js';
import { StockHistoryView, StockStatementView } from '@/pages/reports/reportViews.js';

const TREE: TreeGroup[] = [{ key: 'v', label: 'Stock', items: [
  { key: 'history', label: 'Movement history' }, { key: 'statement', label: 'Daily statement' },
]}];

export function StockHistoryPage() {
  const [view, setView] = useState('history');
  const f = useReportFilters('last30');
  return (
    <PageLayout treeGroups={TREE} treeSelected={view} onTreeSelect={setView}>
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <ReportFilterBar f={f} />
        {view === 'history' ? <StockHistoryView f={f} /> : <StockStatementView f={f} />}
      </div>
    </PageLayout>
  );
}
