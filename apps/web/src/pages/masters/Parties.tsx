import { createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Party } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ACTIVE_FILTER, APPROVAL_FILTER, FilterDef, ListTools } from '@/components/ListTools';
import { ActiveBadge, Badge, Button, PageHeader } from '@/components/ui';
import { ApprovalBadge } from '@/components/MasterApproval';

const col = createColumnHelper<Party>();
const typeLabel = { CUSTOMER: 'Customer', VENDOR: 'Vendor', BOTH: 'Customer & vendor' } as const;

const FILTERS: FilterDef[] = [{ key: 'type', label: 'Type', options: [['CUSTOMER', 'Customer'], ['VENDOR', 'Vendor'], ['BOTH', 'Customer & vendor']] }, ACTIVE_FILTER, APPROVAL_FILTER];

const columns = [
  col.accessor('code', { header: 'Code' }),
  col.accessor('name', { header: 'Name', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('type', { header: 'Type', cell: (c) => <Badge tone="info">{typeLabel[c.getValue()]}</Badge> }),
  col.accessor('gstin', { header: 'GSTIN', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? ''}</span> }),
  col.accessor('city', { header: 'City' }),
  col.accessor('state', { header: 'State' }),
  col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
  col.accessor('approvalStatus', { header: 'Approval', cell: (c) => <ApprovalBadge status={c.getValue()} /> }),
];

export default function Parties() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Party>('parties', '/masters/parties', FILTERS.map((f) => f.key));
  return (
    <>
      <PageHeader
        title="Party Master"
        description="Customers and vendors"
        actions={can(user, 'mst.party.create') && <Link to="/masters/parties/new"><Button><Plus className="h-4 w-4" /> New party</Button></Link>}
      />
      <ListTools list={list} filters={FILTERS} exportPermission="mst.party.export" searchPlaceholder="Search name, code or GSTIN" />
      <DataTable
        columns={columns}
        rows={list.query.data?.items ?? []}
        total={list.query.data?.total ?? 0}
        page={list.page}
        pageSize={list.pageSize}
        loading={list.query.isLoading}
        error={list.query.error}
        onPageChange={list.setPage}
        onRowClick={(p) => navigate(`/masters/parties/${p.id}`)}
      />
    </>
  );
}
