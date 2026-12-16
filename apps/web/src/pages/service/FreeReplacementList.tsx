import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { FR_STATUS_LABEL, FR_STATUSES, FR_TYPES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { FreeReplacement } from './aftersalesForm';

const FILTERS: FilterDef[] = [
  { key: 'status', label: 'Status', options: FR_STATUSES.map((s) => [s, FR_STATUS_LABEL[s]] as const) },
  { key: 'frType', label: 'FR type', options: Object.entries(FR_TYPES) },
];
const col = createColumnHelper<FreeReplacement>();

/** /service/free-replacements: the branch's free replacement requests for the year (12 Sales 5.1), with filters and export. */
export default function FreeReplacementList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<FreeReplacement>('free-replacements', '/service/free-replacements', ['status', 'frType', 'from', 'to', 'partyId']);
  const f = list.filters as Record<string, string | undefined>;
  const columns = [
    col.accessor('docNo', { header: 'FR no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.invoice.docNo, { id: 'invoice', header: 'Invoice no' }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Customer' }),
    col.accessor('frType', { header: 'FR type', cell: (c) => FR_TYPES[c.getValue()] }),
    col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor((r) => r.order?.docNo ?? '—', { id: 'order', header: 'New order no' }),
    col.accessor('requestByName', { header: 'Req. by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('authByName', { header: 'Auth by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={FR_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Free Replacement Requests" description="Goods replaced free under warranty, or supplied free of cost, against an invoice"
        actions={can(user, 'ser.free_replacement.create') && <Link to="/service/free-replacements/new"><Button><Plus className="h-4 w-4" /> New request</Button></Link>} />
      <Card className="mb-3 grid max-w-md grid-cols-2 gap-2">
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={FILTERS} exportPermission="ser.free_replacement.export" savedFilters={false} searchPlaceholder="Search number, customer, invoice, order, item or serial" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/service/free-replacements/${r.id}`)}
        empty="No free replacement requests in this branch and year." />
    </>
  );
}
