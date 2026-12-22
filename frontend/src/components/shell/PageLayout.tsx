import type { ReactNode } from 'react';
import { TreeNav, type TreeGroup } from './TreeNav.js';
import { Toolbar, type ToolbarAction } from './Toolbar.js';
import styles from './PageLayout.module.css';

interface PageLayoutProps {
  /* Toolbar */
  actions?: ToolbarAction[];
  search?: string;
  onSearch?: (v: string) => void;
  searchPlaceholder?: string;
  toolbarExtra?: ReactNode;

  /* Tree nav */
  treeGroups?: TreeGroup[];
  treeSelected?: string;
  onTreeSelect?: (key: string) => void;
  treeCollapsed?: boolean;

  /* List panel */
  children: ReactNode;

  /* Detail panel */
  detailTitle?: string;
  detailTabs?: { key: string; label: string }[];
  activeDetailTab?: string;
  onDetailTabChange?: (key: string) => void;
  detailContent?: ReactNode;
  detailActions?: ReactNode;
  onDetailClose?: () => void;
}

export function PageLayout({
  actions, search, onSearch, searchPlaceholder, toolbarExtra,
  treeGroups, treeSelected, onTreeSelect, treeCollapsed,
  children,
  detailTitle, detailTabs, activeDetailTab, onDetailTabChange,
  detailContent, detailActions, onDetailClose,
}: PageLayoutProps) {
  const hasDetail = !!detailTitle;

  return (
    <div className={styles.page}>
      <Toolbar
        actions={actions}
        search={search}
        onSearch={onSearch}
        searchPlaceholder={searchPlaceholder}
        extra={toolbarExtra}
      />
      <div className={styles.panels}>
        {treeGroups && treeGroups.length > 0 && (
          <TreeNav
            groups={treeGroups}
            selected={treeSelected ?? ''}
            onSelect={onTreeSelect ?? (() => {})}
            collapsed={treeCollapsed}
          />
        )}
        <div className={styles.listPanel}>
          {children}
        </div>
        {hasDetail && (
          <div className={`${styles.detailPanel} ${hasDetail ? '' : styles.hidden}`}>
            <div className={styles.detailHeader}>
              <span className={styles.detailTitle}>{detailTitle}</span>
              {onDetailClose && (
                <button className={styles.detailClose} onClick={onDetailClose} title="Close">×</button>
              )}
            </div>
            {detailActions && (
              <div className={styles.detailActions}>{detailActions}</div>
            )}
            {detailTabs && detailTabs.length > 0 && (
              <div className={styles.detailTabs}>
                {detailTabs.map(t => (
                  <button
                    key={t.key}
                    className={`${styles.detailTab} ${activeDetailTab === t.key ? styles.active : ''}`}
                    onClick={() => onDetailTabChange?.(t.key)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}
            <div className={styles.detailBody}>
              {detailContent}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* Helper components for use inside detail panels */
export function DetailKV({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <div className={styles.detailLabel}>{label}</div>
      <div className={styles.detailValue}>{value}</div>
    </>
  );
}

/* Layout for form and detail pages (not list pages) */
interface FormLayoutProps {
  actions?: ToolbarAction[];
  toolbarExtra?: ReactNode;
  children: ReactNode;
  noPadding?: boolean;
}

export function FormLayout({ actions, toolbarExtra, children, noPadding }: FormLayoutProps) {
  return (
    <div className={styles.page}>
      <Toolbar actions={actions} extra={toolbarExtra} />
      <div className={noPadding ? styles.formBodyNoPad : styles.formBody}>
        {children}
      </div>
    </div>
  );
}
