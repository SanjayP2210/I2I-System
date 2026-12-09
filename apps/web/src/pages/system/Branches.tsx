import { createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Branch } from '@/lib/types';
import { DataTable, SearchBox, useServerList } from '@/components/DataTable';
import { ActiveBadge, Button, PageHeader } from '@/components/ui';

const col = createColumnHelper<Branch>();
const columns = [
  col.accessor('code', { header: 'Code', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('name', { header: 'Name', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('gstin', { header: 'GSTIN', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? ''}</span> }),
  col.accessor('stateCode', { header: 'State code' }),
  col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
];

export default function Branches() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Branch>('branches', '/branches');
  return (
    <>
      <PageHeader
        title="Branches"
        description="Where the company works. Each user works in the branches given in User Master; documents and numbers belong to a branch."
        actions={can(user, 'sys.branch.create') && <Link to="/admin/branches/new"><Button><Plus className="h-4 w-4" /> New branch</Button></Link>}
      />
      <div className="mb-3"><SearchBox value={list.q} onChange={list.setSearch} placeholder="Search code or name" /></div>
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(b) => navigate(`/admin/branches/${b.id}`)} />
    </>
  );
}
