import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ISSUE_STATUS_LABEL, ISSUE_STATUSES, RETURN_KIND_CODES, RETURN_KINDS } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { DocStatusBadge } from './storesUi';
import { IssueReturnRow } from './issueForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ISSUE_STATUSES.map((s) => [s, ISSUE_STATUS_LABEL[s]] as const) };
const KIND: FilterDef = { key: 'kind', label: 'Kind', options: RETURN_KIND_CODES.map((k) => [k, RETURN_KINDS[k]] as const) };
const col = createColumnHelper<IssueReturnRow>();

/** /stores/issue-returns: unused material back from production (IR) and production returns of finished goods or scrap (PR). */
export default function IssueReturnList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<IssueReturnRow>('issue-returns', '/stores/issue-returns', ['status', 'kind', 'issueId', 'jobCardId']);
  const rows = list.query.data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('kind', { header: 'Kind', cell: (c) => (c.getValue() === 'IR' ? 'Issue return' : 'Production return') }),
    col.accessor((r) => r.issue?.docNo ?? '—', { id: 'issue', header: 'Issue' }),
    col.accessor((r) => r.jobCard?.docNo ?? '—', { id: 'jobCard', header: 'Job card' }),
    col.accessor((r) => r.godown.code, { id: 'godown', header: 'Godown' }),
    col.accessor('returnFrom', { header: 'Return from', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('totalQty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    ...(rows.some((r) => r.totalValue !== undefined) ? [col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('authByName', { header: 'Authorised by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={ISSUE_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Issue and Production Returns" description="Unused material back against an issue; finished goods or scrap back from a job card or production order"
        actions={can(user, 'sto.issue_return.create') && <Link to="/stores/issue-returns/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS, KIND]} savedFilters={false} searchPlaceholder="Search number, issue, job card or production order" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/issue-returns/${r.id}`)}
        empty="No returns in this branch and year." />
    </>
  );
}
