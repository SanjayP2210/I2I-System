import { createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { User } from '@/lib/types';
import { DataTable, SearchBox, useServerList } from '@/components/DataTable';
import { ActiveBadge, Button, PageHeader } from '@/components/ui';

const col = createColumnHelper<User>();
const columns = [
  col.accessor('username', { header: 'Username', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('fullName', { header: 'Full name' }),
  col.accessor('email', { header: 'Email', cell: (c) => <span className="text-muted-foreground">{c.getValue()}</span> }),
  col.accessor((u) => u.roles.map((r) => r.role.name).join(', '), { id: 'roles', header: 'Roles' }),
  col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
];

export default function Users() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<User>('users', '/users');
  return (
    <>
      <PageHeader
        title="Users"
        description="Who can sign in, and with which roles"
        actions={can(user, 'sys.user.create') && <Link to="/admin/users/new"><Button><Plus className="h-4 w-4" /> New user</Button></Link>}
      />
      <div className="mb-3"><SearchBox value={list.q} onChange={list.setSearch} placeholder="Search username or name" /></div>
      <DataTable
        columns={columns}
        rows={list.query.data?.items ?? []}
        total={list.query.data?.total ?? 0}
        page={list.page}
        pageSize={list.pageSize}
        loading={list.query.isLoading}
        error={list.query.error}
        onPageChange={list.setPage}
        onRowClick={(u) => navigate(`/admin/users/${u.id}`)}
      />
    </>
  );
}
