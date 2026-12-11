import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { INDENT_DEPARTMENTS, INDENT_STATUS_LABEL, INDENT_STATUSES, IndentDepartment } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { IndentRow } from './purchaseForm';
import { IndentStatusBadge } from './purchaseUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: INDENT_STATUSES.map((s) => [s, INDENT_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<IndentRow>();

/** /purchase/indents: indents of the branch and year. Approved (Authorised) indents are what Purchase works from. */
export default function IndentList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<IndentRow>('indent', '/purchase/indents', ['status']);
  const rows = list.query.data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}{c.row.original.revision > 0 && <span className="text-muted-foreground"> rev {c.row.original.revision}</span>}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('department', { header: 'Department', cell: (c) => INDENT_DEPARTMENTS[c.getValue() as IndentDepartment] ?? c.getValue() }),
    col.accessor((r) => r.order?.docNo ?? '', { id: 'order', header: 'Order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : 'Stock') }),
    col.accessor((r) => r.prodOrder?.docNo ?? '', { id: 'prodOrder', header: 'Production order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor('machineDetails', { header: 'Machine', cell: (c) => c.getValue() ?? '—' }),
    col.accessor((r) => r._count.lines, { id: 'lines', header: 'Lines', meta: { align: 'right' } }),
    col.accessor('totalQty', { header: 'Total qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    // Absent for a role that hides the purchase rate.
    ...(rows.some((r) => r.totalValue !== undefined) ? [col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('enteredByName', { header: 'Entered by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('authByName', { header: 'Authorised by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <IndentStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Indents" description="What Purchase is asked to buy: raised from the shortage list, from minimum stock levels, from requisitions, or by hand for customised parts"
        actions={can(user, 'pur.indent.create') && (
          <div className="flex gap-2">
            {can(user, 'pur.shortage.view') && <Link to="/purchase/shortage"><Button variant="secondary">Shortage list</Button></Link>}
            <Link to="/purchase/indents/new"><Button><Plus className="h-4 w-4" /> Manual indent</Button></Link>
          </div>
        )} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search number, order, machine or item" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/purchase/indents/${r.id}`)}
        empty="No indents in this branch and year." />
    </>
  );
}
