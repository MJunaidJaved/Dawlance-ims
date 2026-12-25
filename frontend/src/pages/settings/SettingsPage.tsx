import { useState } from 'react';
import type { TreeGroup } from '@/components/shell/TreeNav.js';
import { PageLayout } from '@/components/shell/PageLayout.js';
import { BackupPanel } from './BackupPanel.js';
import { WebsiteSyncPanel } from './WebsiteSyncPanel.js';
import { DataTable, type Column } from '@/components/data/DataTable.js';
import { Badge } from '@/components/base/Badge.js';
import { usePermission } from '@/hooks/usePermission.js';
import { useQuery } from '@/hooks/useQuery.js';

type Tab = 'backup' | 'websitesync' | 'users' | 'roles' | 'devices';

interface User   { id: string; full_name: string; username: string; role_name: string; is_active: number; }
interface Device { id: string; code: string; name: string; status: string; }

const TREE: TreeGroup[] = [
  { key: 'section', label: 'Section', items: [
    { key: 'backup',  label: 'Backup & Restore' },
    { key: 'websitesync', label: 'Website Sync' },
    { key: 'users',   label: 'Users' },
    { key: 'roles',   label: 'Roles' },
    { key: 'devices', label: 'Devices' },
  ]},
];

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('backup');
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
    >
      {tab === 'backup' && <BackupPanel />}
      {tab === 'websitesync' && <WebsiteSyncPanel />}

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
