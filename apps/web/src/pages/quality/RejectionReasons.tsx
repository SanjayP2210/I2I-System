import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, Button, PageHeader } from '@/components/ui';

interface Reason { id: string; code: string; name: string; isActive: boolean }
const ACTIVE: FilterDef = { key: 'active', label: 'Status', options: [['true', 'Active'], ['false', 'Inactive']] };
const col = createColumnHelper<Reason>();

/** /quality/rejection-reasons: the reasons QC picks for a rejected quantity (Admin and Quality). */
export default function RejectionReasons() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Reason>('rejection-reasons', '/quality/rejection-reasons', ['active']);
  const columns = [
    col.accessor('code', { header: 'Code', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('name', { header: 'Reason' }),
    col.accessor('isActive', { header: 'Status', cell: (c) => <Badge tone={c.getValue() ? 'success' : 'neutral'}>{c.getValue() ? 'Active' : 'Inactive'}</Badge> }),
  ];
  return (
    <>
      <PageHeader title="Rejection Reasons" description="Why QC rejects goods; only active reasons can be picked"
        actions={can(user, 'qc.rejection_reason.create') && <Link to="/quality/rejection-reasons/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[ACTIVE]} savedFilters={false} searchPlaceholder="Search code or reason" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/quality/rejection-reasons/${r.id}`)} empty="No reasons." />
    </>
  );
}
