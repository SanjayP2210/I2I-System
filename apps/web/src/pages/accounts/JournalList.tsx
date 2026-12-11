import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { JournalRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<JournalRow>();

/** /accounts/journals: journal vouchers (adjustments between ledgers) of the branch and year. */
export default function JournalList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<JournalRow>('journal', '/accounts/journals', ['status']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not posted)'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('refNo', { header: 'Reference', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('adjustReason', { header: 'Reason' }),
    col.accessor('narration', { header: 'Narration', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('totalDebit', { header: 'Debit', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('totalCredit', { header: 'Credit', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <AccStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Journals" description="Adjustments between ledgers: debits equal credits, with the reason; posted when a second user approves"
        actions={can(user, 'acc.journal.create') && <Link to="/accounts/journals/new"><Button><Plus className="h-4 w-4" /> New journal</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} exportPermission="acc.journal.export" searchPlaceholder="Search number, reference or narration" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/journals/${r.id}`)}
        empty="No journals in this branch and year." />
    </>
  );
}
