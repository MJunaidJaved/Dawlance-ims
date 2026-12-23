import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLayout, DetailKV } from '@/components/shell/PageLayout.js';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { DataTable, type Column, type ContextAction } from '@/components/data/DataTable.js';
import { MoneyDisplay } from '@/components/data/MoneyDisplay.js';
import { Badge } from '@/components/base/Badge.js';
import { Button } from '@/components/base/Button.js';
import { useQuery } from '@/hooks/useQuery.js';
import { useDebounce } from '@/hooks/useDebounce.js';
import { getProductImagePath } from '@/utils/getAssetPath.js';
import { resizeCloud } from '@/utils/catalog.js';

interface Category { id: string; name: string; parent_id?: string | null; }

interface Product {
  id: string;
  model_code: string;
  name: string;
  category_id: string;
  category_name: string;
  cash_price: number;
  cost_price: number;
  is_serialized: number;
  is_active: number;
  thumbnail_url?: string | null;
  image_filename?: string | null;
}

const STATIC_TREE: TreeGroup[] = [
  { key: 'filter', label: 'Filter', items: [
    { key: 'all',        label: 'All Products' },
    { key: 'active',     label: 'Active Only' },
    { key: 'inactive',   label: 'Inactive' },
    { key: 'serialized', label: 'Serialized' },
  ]},
];

function Thumb({ src, fallback, size }: { src?: string | null; fallback: string; size: number }) {
  const [bad, setBad] = useState(false);
  const url = !bad && src ? resizeCloud(src, size * 3) : fallback;
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      onError={() => setBad(true)}
      style={{ width: size, height: size, objectFit: 'contain', display: 'block' }}
    />
  );
}

export function ProductListPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [treeFilter, setTreeFilter] = useState('all');
  const [selected, setSelected] = useState<Product | null>(null);
  const [detailTab, setDetailTab] = useState('info');
  const debouncedSearch = useDebounce(search, 300);

  const { data, loading, error, refetch } = useQuery<Product[]>('/api/products');
  const { data: categories } = useQuery<Category[]>('/api/categories');

  const childrenOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const c of Array.isArray(categories) ? categories : []) {
      if (c.parent_id) m.set(c.parent_id, [...(m.get(c.parent_id) ?? []), c.id]);
    }
    return m;
  }, [categories]);

  const treeGroups: TreeGroup[] = useMemo(() => {
    const all = Array.isArray(categories) ? categories : [];
    const items: { key: string; label: string }[] = [];
    for (const p of all.filter(c => !c.parent_id)) {
      items.push({ key: `cat-${p.id}`, label: p.name });
      for (const c of all.filter(x => x.parent_id === p.id)) {
        items.push({ key: `cat-${c.id}`, label: `› ${c.name}` });
      }
    }
    return [
      ...STATIC_TREE,
      ...(items.length > 0 ? [{ key: 'category', label: 'By Category', items }] : []),
    ];
  }, [categories]);

  const rows = (Array.isArray(data) ? data : []).filter(p => {
    const q = debouncedSearch.toLowerCase();
    const matchSearch = !q || p.name.toLowerCase().includes(q) || p.model_code.toLowerCase().includes(q);
    let matchTree = true;
    if (treeFilter === 'active') matchTree = !!p.is_active;
    else if (treeFilter === 'inactive') matchTree = !p.is_active;
    else if (treeFilter === 'serialized') matchTree = !!p.is_serialized;
    else if (treeFilter.startsWith('cat-')) {
      const categoryId = treeFilter.slice(4);
      const ids = new Set([categoryId, ...(childrenOf.get(categoryId) ?? [])]);
      matchTree = ids.has(p.category_id);
    }
    return matchSearch && matchTree;
  });

  const cols: Column<Product>[] = [
    { key: 'photo',      header: '',            width: 50,  render: r => <Thumb src={r.thumbnail_url} fallback={getProductImagePath(r.image_filename ?? null)} size={32} /> },
    { key: 'model_code', header: 'Model',       width: 110, render: r => r.model_code, sortable: true },
    { key: 'name',       header: 'Name',        width: 220, render: r => r.name, sortable: true },
    { key: 'category',   header: 'Category',    width: 130, render: r => r.category_name ?? '--', sortable: true },
    { key: 'price',      header: 'Cash Price',  width: 100, render: r => <MoneyDisplay amount={Number(r.cash_price) || 0} />, align: 'right' },
    { key: 'cost',       header: 'Cost Price',  width: 100, render: r => <MoneyDisplay amount={Number(r.cost_price) || 0} />, align: 'right' },
    { key: 'serial',     header: 'Serial',      width: 55,  render: r => r.is_serialized ? 'Yes' : 'No' },
    { key: 'status',     header: 'Status',      width: 70,  render: r => <Badge variant={r.is_active ? 'success' : 'default'}>{r.is_active ? 'Active' : 'Inactive'}</Badge>, sortable: true },
  ];

  const contextActions: ContextAction<Product>[] = [
    { label: 'View Detail', onClick: p => setSelected(p) },
    { label: 'Edit',        onClick: p => navigate(`/products/${p.id}/edit`) },
    { label: 'Print Label', onClick: () => {} },
  ];

  return (
    <PageLayout
      actions={[
        { label: '+ New Product', primary: true, onClick: () => navigate('/products/new') },
        { label: 'Edit', disabled: !selected, onClick: () => selected && navigate(`/products/${selected.id}/edit`) },
        { label: 'Refresh', onClick: () => refetch() },
      ]}
      search={search}
      onSearch={setSearch}
      searchPlaceholder="Search products... (Ctrl+F)"
      treeGroups={treeGroups}
      treeSelected={treeFilter}
      onTreeSelect={setTreeFilter}
      detailTitle={selected ? `${selected.model_code} -- ${selected.name}` : undefined}
      detailTabs={[{ key: 'info', label: 'Info' }, { key: 'stock', label: 'Stock' }]}
      activeDetailTab={detailTab}
      onDetailTabChange={setDetailTab}
      onDetailClose={() => setSelected(null)}
      detailActions={
        <>
          <Button size="toolbar" onClick={() => selected && navigate(`/products/${selected.id}`)}>Full Details</Button>
          <Button size="toolbar" onClick={() => selected && navigate(`/products/${selected.id}/edit`)}>Edit</Button>
          <Button size="toolbar" variant="secondary">Print</Button>
        </>
      }
      detailContent={selected ? (
        detailTab === 'info' ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'center', padding: 8, background: 'var(--color-gray-50)', marginBottom: 6 }}>
              <Thumb key={selected.id} src={selected.thumbnail_url} fallback={getProductImagePath(selected.image_filename ?? null)} size={140} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '1px 0' }}>
              <DetailKV label="Model"    value={selected.model_code} />
              <DetailKV label="Name"     value={selected.name} />
              <DetailKV label="Category" value={selected.category_name ?? '--'} />
              <DetailKV label="Cash Price"  value={<MoneyDisplay amount={Number(selected.cash_price) || 0} />} />
              <DetailKV label="Cost Price"  value={<MoneyDisplay amount={Number(selected.cost_price) || 0} />} />
              <DetailKV label="Serialized"  value={selected.is_serialized ? 'Yes' : 'No'} />
              <DetailKV label="Status"      value={<Badge variant={selected.is_active ? 'success' : 'default'}>{selected.is_active ? 'Active' : 'Inactive'}</Badge>} />
            </div>
          </div>
        ) : (
          <div style={{ padding: '10px', fontSize: '12px', color: 'var(--color-gray-500)' }}>
            Stock data loading...
          </div>
        )
      ) : null}
    >
      {error ? (
        <div style={{ padding: 16, color: 'var(--color-error)', fontSize: 12 }}>
          Could not load products.{' '}
          <button onClick={refetch} style={{ color: 'var(--color-primary)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12 }}>Retry</button>
        </div>
      ) : (
        <DataTable
          columns={cols}
          rows={rows}
          rowKey={r => r.id}
          loading={loading}
          selectedId={selected?.id}
          onSelect={row => setSelected(row)}
          onDoubleClick={p => navigate(`/products/${p.id}`)}
          contextActions={contextActions}
          emptyMessage={loading ? '' : rows.length === 0 && data?.length ? 'No products match the filter' : 'No products found — seed the catalog first'}
        />
      )}
    </PageLayout>
  );
}
