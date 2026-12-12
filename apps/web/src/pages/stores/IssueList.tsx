import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ISSUE_STATUS_LABEL, ISSUE_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { DocStatusBadge } from './storesUi';
import { IssueRow } from './issueForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ISSUE_STATUSES.map((s) => [s, ISSUE_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<IssueRow>();

/** /stores/issues: issues to production of the branch and year (12 Stores "Issue Entry"), against a requisition, job card or production order. */
export default function IssueList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<IssueRow>('issues', '/stores/issues', ['status', 'jobCardId', 'requisitionId', 'prodOrderId']);
  const rows = list.query.data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? 'Not saved yet'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.godown?.code ?? '—', { id: 'godown', header: 'Godown' }),
    col.accessor((r) => r.requisition?.docNo ?? '—', { id: 'requisition', header: 'Requisition' }),
    col.accessor((r) => r.jobCard?.docNo ?? '—', { id: 'jobCard', header: 'Job card' }),
    col.accessor((r) => r.prodOrder?.docNo ?? '—', { id: 'prodOrder', header: 'Production order' }),
    col.accessor('issueTo', { header: 'Issue to', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('totalQty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    ...(rows.some((r) => r.totalValue !== undefined) ? [col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('enteredByName', { header: 'Entered by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('authByName', { header: 'Authorised by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={ISSUE_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Issue to Production" description="Material out of a godown to the shop floor: usable stock only, at the valuation cost of the day"
        actions={can(user, 'sto.issue.create') && <Link to="/stores/issues/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search number, requisition, job card, production order or item" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/issues/${r.id}`)}
        empty="No issues in this branch and year." />
    </>
  );
}
