import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { RETURN_DECISIONS, RETURN_REASONS, RETURN_STATUS_LABEL, RETURN_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { SalesReturn } from './returnForm';

const FILTERS: FilterDef[] = [
  { key: 'status', label: 'Status', options: RETURN_STATUSES.map((s) => [s, RETURN_STATUS_LABEL[s]] as const) },
  { key: 'returnReason', label: 'Reason', options: Object.entries(RETURN_REASONS) },
  { key: 'decision', label: 'Decision', options: Object.entries(RETURN_DECISIONS) },
];
const col = createColumnHelper<SalesReturn>();

/** /service/returns: the branch's sales returns for the year (10 "Sales Return"), with filters and export. */
export default function SalesReturnList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<SalesReturn>('sales-returns', '/service/returns', ['status', 'returnReason', 'decision', 'from', 'to', 'partyId']);
  const f = list.filters as Record<string, string | undefined>;
  const columns = [
    col.accessor('docNo', { header: 'Return no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Customer' }),
    col.accessor((r) => r.invoice.docNo, { id: 'invoice', header: 'Invoice no' }),
    col.accessor('returnReason', { header: 'Reason', cell: (c) => RETURN_REASONS[c.getValue()] }),
    col.accessor('decision', { header: 'Decision', cell: (c) => RETURN_DECISIONS[c.getValue()] }),
    col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor((r) => r.order?.docNo ?? (r.creditNote ? r.creditNote.docNo ?? 'Draft credit note' : '—'), { id: 'outcome', header: 'Outcome' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={RETURN_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Sales Returns" description="Goods customers send back: received, inspected, then replaced, repaired or credited"
        actions={can(user, 'ser.sales_return.create') && <Link to="/service/returns/new"><Button><Plus className="h-4 w-4" /> New sales return</Button></Link>} />
      <Card className="mb-3 grid max-w-md grid-cols-2 gap-2">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={FILTERS} exportPermission="ser.sales_return.export" savedFilters={false} searchPlaceholder="Search number, customer, invoice, item, serial, order or credit note" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/service/returns/${r.id}`)}
        empty="No sales returns in this branch and year." />
    </>
  );
}
