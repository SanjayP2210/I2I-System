import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { EINVOICE_OPEN, EINVOICE_STATUSES } from '@erp/shared';
import { formatDate, formatINR } from '@/lib/format';
import { PendingIrnRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { EinvoiceBadge } from './dispatchUi';

const STATUS: FilterDef = { key: 'einvoiceStatus', label: 'E-invoice', options: EINVOICE_OPEN.map((s) => [s, EINVOICE_STATUSES[s]] as const) };
const col = createColumnHelper<PendingIrnRow>();
const columns = [
  col.accessor('docNo', { header: 'Invoice no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Bill to' }),
  col.accessor('invoiceTotal', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  col.accessor('einvoiceStatus', { header: 'E-invoice', cell: (c) => <EinvoiceBadge status={c.getValue()} /> }),
];

/** /dispatch/einvoice/pending: issued invoices still waiting for their IRN (or its cancellation), or whose GSP job failed. */
export default function PendingIrnList() {
  const navigate = useNavigate();
  const list = useServerList<PendingIrnRow>('einvoice-pending', '/dispatch/einvoice/pending', ['einvoiceStatus']);
  return (
    <>
      <PageHeader title="Pending IRN" description="The invoice stays issued and usable while its e-invoice is pending or failed; open it to see the GSP's answer and retry." />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search invoice no, order no or party" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/dispatch/invoices/${r.id}`)}
        empty="No invoice is waiting for its IRN." />
    </>
  );
}
