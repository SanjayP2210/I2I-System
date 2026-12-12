import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { REQUISITION_STATUS_LABEL, REQUISITION_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { RequisitionRow } from '../purchase/purchaseForm';
import { RequisitionStatusBadge } from '../purchase/purchaseUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: REQUISITION_STATUSES.map((s) => [s, REQUISITION_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<RequisitionRow>();

/** /stores/requisitions: Production's requests to Stores for material, by production order, order or job card. */
export default function RequisitionList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<RequisitionRow>('requisition', '/stores/requisitions', ['status']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('requiredDate', { header: 'Required by', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    col.accessor((r) => r.prodOrder?.docNo ?? '', { id: 'prodOrder', header: 'Production order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor((r) => r.order?.docNo ?? '', { id: 'order', header: 'Order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor((r) => r.jobCard?.docNo ?? r.jobCardNo ?? '—', { id: 'jobCard', header: 'Job card' }),
    col.accessor((r) => r.godown?.code ?? '', { id: 'godown', header: 'Godown', cell: (c) => c.getValue() || '—' }),
    col.accessor((r) => r._count.lines, { id: 'lines', header: 'Lines', meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <RequisitionStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Requisitions" description="Production asks Stores for material; Stores issues it, or it is indented when stock is short"
        actions={can(user, 'sto.requisition.create') && <Link to="/stores/requisitions/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search number, order, production order or job card" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/requisitions/${r.id}`)}
        empty="No requisitions in this branch and year." />
    </>
  );
}
