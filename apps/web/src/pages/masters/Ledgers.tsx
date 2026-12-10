import { createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatINR } from '@/lib/format';
import { Ledger } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ACTIVE_FILTER, APPROVAL_FILTER, FilterDef, ListTools } from '@/components/ListTools';
import { ActiveBadge, Button, PageHeader } from '@/components/ui';
import { ApprovalBadge } from '@/components/MasterApproval';

export const GROUP_LABEL = { ASSET: 'Asset', LIABILITY: 'Liability', INCOME: 'Income', EXPENSE: 'Expense' } as const;

const FILTERS: FilterDef[] = [{ key: 'group', label: 'Group', options: Object.entries(GROUP_LABEL) }, ACTIVE_FILTER, APPROVAL_FILTER];

const col = createColumnHelper<Ledger>();
const columns = [
  col.accessor('code', { header: 'Code' }),
  col.accessor('name', { header: 'Name', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('group', { header: 'Group', cell: (c) => GROUP_LABEL[c.getValue()] }),
  col.accessor('openingBalance', { header: 'Opening balance', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
  col.accessor('approvalStatus', { header: 'Approval', cell: (c) => <ApprovalBadge status={c.getValue()} /> }),
];

export default function Ledgers() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Ledger>('ledgers', '/masters/ledgers', FILTERS.map((f) => f.key));
  return (
    <>
      <PageHeader
        title="Ledger Master"
        description="Accounts and opening balances"
        actions={can(user, 'mst.ledger.create') && <Link to="/masters/ledgers/new"><Button><Plus className="h-4 w-4" /> New ledger</Button></Link>}
      />
      <ListTools list={list} filters={FILTERS} exportPermission="mst.ledger.export" searchPlaceholder="Search name or code" />
      <DataTable
        columns={columns}
        rows={list.query.data?.items ?? []}
        total={list.query.data?.total ?? 0}
        page={list.page}
        pageSize={list.pageSize}
        loading={list.query.isLoading}
        error={list.query.error}
        onPageChange={list.setPage}
        onRowClick={(l) => navigate(`/masters/ledgers/${l.id}`)}
      />
    </>
  );
}
