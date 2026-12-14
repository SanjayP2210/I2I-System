import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES, NOTE_KINDS, NOTE_REASONS, NoteKind, NoteReason } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, NoteRow, Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Button, Field, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';
import { TotalsBar } from './payablesUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const KIND: FilterDef = { key: 'kind', label: 'Kind', options: (Object.keys(NOTE_KINDS) as NoteKind[]).map((k) => [k, NOTE_KINDS[k]] as const) };
const col = createColumnHelper<NoteRow>();

/** /accounts/notes: debit notes (against posted vendor bills) and credit notes (against issued sales invoices) of the branch and year. */
export default function NoteList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<NoteRow>('note', '/accounts/notes', ['kind', 'status', 'partyId']);
  const data = list.query.data as (Page<NoteRow> & { summary?: { total: string; adjusted: string } }) | undefined;
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not posted)'}</span> }),
    col.accessor('kind', { header: 'Kind', cell: (c) => NOTE_KINDS[c.getValue()] ?? c.getValue() }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
    col.accessor('sourceNo', { header: 'Against', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}</span> }),
    col.accessor('noteReason', { header: 'Reason', cell: (c) => NOTE_REASONS[c.getValue() as NoteReason] ?? c.getValue() }),
    col.accessor('total', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('adjustedAmount', { header: 'Adjusted', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <AccStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Debit and Credit Notes" description="Debit notes reduce what we owe a vendor on a posted bill; credit notes reduce what a customer owes on an issued invoice"
        actions={can(user, 'acc.note.create') && <Link to="/accounts/notes/new"><Button><Plus className="h-4 w-4" /> New note</Button></Link>} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Party" htmlFor="partyId" className="min-w-64">
          <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" searchable allowEmpty emptyLabel="All parties"
            value={list.filters.partyId ?? ''} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
        </Field>
      </div>
      <ListTools list={list} filters={[KIND, STATUS]} savedFilters={false} exportPermission="acc.note.export" searchPlaceholder="Search number, party or source" />
      {data?.summary && (
        <TotalsBar>
          <span>Total <strong>{formatINR(data.summary.total)}</strong></span>
          <span>Adjusted <strong>{formatINR(data.summary.adjusted)}</strong></span>
          <span>Unadjusted <strong>{formatINR(Number(data.summary.total) - Number(data.summary.adjusted))}</strong></span>
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/notes/${r.id}`)}
        empty="No debit or credit notes in this branch and year." />
    </>
  );
}
