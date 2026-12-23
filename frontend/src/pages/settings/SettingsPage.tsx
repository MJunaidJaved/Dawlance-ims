import { useState } from 'react';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { PageLayout } from '@/components/shell/PageLayout.js';
import { Input } from '@/components/base/Input.js';
import { Select } from '@/components/base/Select.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { Badge } from '@/components/base/Badge.js';
import { usePermission } from '@/hooks/usePermission.js';
import { useQuery } from '@/hooks/useQuery.js';

type Tab = 'general' | 'users' | 'roles' | 'devices';

interface User   { id: string; full_name: string; username: string; role_name: string; is_active: number; }
interface Device { id: string; code: string; name: string; status: string; }

const TREE: TreeGroup[] = [
  { key: 'section', label: 'Section', items: [
    { key: 'general', label: 'General' },
    { key: 'users',   label: 'Users' },
    { key: 'roles',   label: 'Roles' },
    { key: 'devices', label: 'Devices' },
  ]},
];

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('general');
  const canManageRoles = usePermission('role.manage');

  const { data: users, loading: usersLoading } = useQuery<User[]>(tab === 'users' ? '/api/users' : null);
  const { data: devices, loading: devicesLoading } = useQuery<Device[]>(tab === 'devices' ? '/api/devices' : null);

  const userCols: Column<User>[] = [
    { key: 'name',     header: 'Name',     render: r => r.full_name, sortable: true },
    { key: 'username', header: 'Username', width: 100, render: r => r.username },
    { key: 'role',     header: 'Role',     width: 100, render: r => r.role_name },
    { key: 'status',   header: 'Status',   width: 70,  render: r => <Badge variant={r.is_active ? 'success' : 'error'}>{r.is_active ? 'Active' : 'Inactive'}</Badge> },
  ];

  const deviceCols: Column<Device>[] = [
    { key: 'code',   header: 'Code',   width: 70,  render: r => r.code },
    { key: 'name',   header: 'Name',               render: r => r.name },
    { key: 'status', header: 'Status', width: 70,  render: r => <Badge variant={r.status === 'active' ? 'success' : 'error'}>{r.status}</Badge> },
  ];

  return (
    <PageLayout
      treeGroups={TREE}
      treeSelected={tab}
      onTreeSelect={k => setTab(k as Tab)}
      actions={tab === 'users' ? [{ label: '+ New User', primary: true, onClick: () => {} }] : tab === 'general' ? [{ label: 'Save Settings', primary: true, onClick: () => {} }] : undefined}
    >
      {tab === 'general' && (
        <div style={{ padding: '12px', maxWidth: '400px', display: 'flex', flexDirection: 'column', gap: '8px', background: 'var(--color-white)', border: '1px solid var(--color-gray-200)', margin: '10px' }}>
          <Input label="Business Name"      defaultValue="Dawlance Franchise" />
          <Select label="Pricing Method">
            <option>Cash price (fixed)</option>
            <option>Cost + markup</option>
          </Select>
          <Input label="Max Offline Hours" type="number" defaultValue="72" />
        </div>
      )}

      {tab === 'users' && (
        <DataTable columns={userCols} rows={Array.isArray(users) ? users : []} rowKey={r => r.id} loading={usersLoading} emptyMessage="No users configured" />
      )}

      {tab === 'roles' && (
        <div style={{ padding: '20px', color: 'var(--color-gray-500)', fontSize: '12px' }}>
          {canManageRoles ? 'Role management coming soon.' : 'You need role.manage permission to view this section.'}
        </div>
      )}

      {tab === 'devices' && (
        <DataTable columns={deviceCols} rows={Array.isArray(devices) ? devices : []} rowKey={r => r.id} loading={devicesLoading} emptyMessage="No devices configured" />
      )}
    </PageLayout>
  );
}
