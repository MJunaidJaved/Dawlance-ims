import { useState, type ReactNode } from 'react';
import { PageLayout } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { ReportFilterBar } from '@/components/data/ReportFilterBar.js';
import { useReportFilters, type ReportFilterState } from '@/hooks/useReportRange.js';
import {
  AuditView, CategoryView, ClosingHistoryView, CollectionsView, CreditCustomersView, DailySummaryView,
  OverdueView, PendingView, ProductProfitView, StockHistoryView, StockStatementView, SupplierPayablesView,
} from './reportViews.js';
import { StockOnHandView, SalesListView } from './legacyViews.js';

interface Def { title: string; filter: 'range+product' | 'range' | 'none'; render: (f: ReportFilterState) => ReactNode }

const REPORTS: Record<string, Def> = {
  summary:   { title: 'Daily sales summary',        filter: 'range+product', render: f => <DailySummaryView f={f} /> },
  sales:     { title: 'Sales list',                 filter: 'range',         render: f => <SalesListView f={f} /> },
  profit:    { title: 'Profit by product',          filter: 'range+product', render: f => <ProductProfitView f={f} /> },
  category:  { title: 'Category & sale type',       filter: 'range+product', render: f => <CategoryView f={f} /> },
  overdue:   { title: 'Overdue installments (ageing)', filter: 'none',       render: f => <OverdueView f={f} /> },
  collect:   { title: 'Collections',                filter: 'range',         render: f => <CollectionsView f={f} /> },
  credit:    { title: 'Customers owing (udhaar)',   filter: 'none',          render: f => <CreditCustomersView f={f} /> },
  pending:   { title: 'Pending verification',       filter: 'none',          render: f => <PendingView f={f} /> },
  stock:     { title: 'Stock on hand',              filter: 'none',          render: f => <StockOnHandView f={f} /> },
  statement: { title: 'Stock statement',            filter: 'range+product', render: f => <StockStatementView f={f} /> },
  history:   { title: 'Stock history',              filter: 'range+product', render: f => <StockHistoryView f={f} /> },
  payables:  { title: 'Supplier payables',          filter: 'none',          render: f => <SupplierPayablesView f={f} /> },
  closings:  { title: 'Day-closing history',        filter: 'none',          render: f => <ClosingHistoryView f={f} /> },
  audit:     { title: 'Audit log',                  filter: 'range',         render: f => <AuditView f={f} /> },
};

const TREE: TreeGroup[] = [
  { key: 'sales', label: 'Sales & profit', items: [
    { key: 'summary', label: 'Daily summary' }, { key: 'sales', label: 'Sales list' },
    { key: 'profit', label: 'Profit by product' }, { key: 'category', label: 'Category & type' },
  ]},
  { key: 'credit', label: 'Credit & installments', items: [
    { key: 'overdue', label: 'Overdue ageing' }, { key: 'collect', label: 'Collections' },
    { key: 'credit', label: 'Customers owing' }, { key: 'pending', label: 'Pending verification' },
  ]},
  { key: 'stock', label: 'Stock', items: [
    { key: 'stock', label: 'Stock on hand' }, { key: 'statement', label: 'Stock statement' }, { key: 'history', label: 'Stock history' },
  ]},
  { key: 'fin', label: 'Finance & control', items: [
    { key: 'payables', label: 'Supplier payables' }, { key: 'closings', label: 'Day-closing history' }, { key: 'audit', label: 'Audit log' },
  ]},
];

export function ReportsPage() {
  const [key, setKey] = useState('summary');
  const f = useReportFilters('last30');
  const def = REPORTS[key]!;

  return (
    <PageLayout
      treeGroups={TREE} treeSelected={key} onTreeSelect={setKey}
      actions={[{ label: 'Print', onClick: () => window.print() }]}
    >
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{def.title}</div>
        {def.filter !== 'none' && <ReportFilterBar f={f} showProduct={def.filter === 'range+product'} />}
        {def.render(f)}
      </div>
    </PageLayout>
  );
}
