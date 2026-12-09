import { createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { FinancialYear } from '@/lib/types';
import { fyLabel } from '@/lib/workContext';
import { DataTable, useServerList } from '@/components/DataTable';
import { ActiveBadge, Badge, Button, PageHeader } from '@/components/ui';

const col = createColumnHelper<FinancialYear>();
const columns = [
  col.accessor('code', { header: 'Year', cell: (c) => <span className="font-medium">{fyLabel(c.getValue())} <span className="font-mono text-xs text-muted-foreground">{c.getValue()}</span></span> }),
  col.accessor('startDate', { header: 'From', cell: (c) => formatDate(c.getValue()) }),
  col.accessor('endDate', { header: 'To', cell: (c) => formatDate(c.getValue()) }),
  col.accessor((y) => y, {
    id: 'state', header: 'State',
    cell: (c) => <span className="flex gap-1">{c.getValue().isCurrent && <Badge tone="info">Current</Badge>}<Badge tone={c.getValue().isOpen ? 'success' : 'neutral'}>{c.getValue().isOpen ? 'Open' : 'Closed'}</Badge></span>,
  }),
  col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
];

export default function FinancialYears() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<FinancialYear>('financial-years', '/financial-years');
  return (
    <>
      <PageHeader
        title="Financial Years"
        description="1 April to 31 March. The current year is offered first at sign-in; a closed year takes no new documents."
        actions={can(user, 'sys.fy.create') && <Link to="/admin/financial-years/new"><Button><Plus className="h-4 w-4" /> New year</Button></Link>}
      />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(y) => navigate(`/admin/financial-years/${y.id}`)} />
    </>
  );
}
