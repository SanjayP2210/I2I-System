import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { ChequeReturnRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<ChequeReturnRow>();

/** /accounts/cheque-returns: receipts the bank sent back, dated in the working year; the receipt may be of an earlier one. */
export default function ChequeReturnList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<ChequeReturnRow>('cheque-return', '/accounts/cheque-returns', ['status', 'partyId', 'from', 'to']);
  const data = list.query.data;
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not posted)'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
    col.accessor((r) => r.receipt.docNo ?? '', { id: 'receipt', header: 'Receipt', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor((r) => r.receipt.docDate, { id: 'receiptDate', header: 'Receipt date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('returnReason', { header: 'Returned because' }),
    col.accessor('amount', { header: 'Amount', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <AccStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Cheque Returns" description="Receipts the bank sent back: the receipt is reversed in this year and its bills are open again, also when the receipt is of a closed year"
        actions={can(user, 'acc.cheque_return.create') && <Link to="/accounts/cheque-returns/new"><Button><Plus className="h-4 w-4" /> New cheque return</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} exportPermission="acc.cheque_return.export" searchPlaceholder="Search number, receipt or party" />
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/cheque-returns/${r.id}`)}
        empty="No cheque returns in this branch and year." />
    </>
  );
}
