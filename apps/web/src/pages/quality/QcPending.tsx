import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Card, Field, Input, PageHeader } from '@/components/ui';
import { hidesCost } from '../stores/openingStockForm';
import { Ref } from './qcForm';

interface Row { id: string; docId: string; docNo: string; docDate: string; voucher: string; vendorName: string; refNo: string | null; poNo: string | null; itemCode: string; itemName: string; uom: string; godown: string; location: string | null; qty: number; qcAcceptedQty: number; qcRejectedQty: number; pending: number; ageDays: number; pendingAmount?: number }
interface Pending extends Page<Row> { summary: { lines: number; pending: number; pendingAmount?: number } }
const col = createColumnHelper<Row>();

/** /quality/pending: GRN lines with goods waiting for QC, oldest first, with their age; a GAM starts from the GRN. */
export default function QcPending() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const list = useServerList<Row>('qc-pending', '/quality/pending', ['vendorId', 'itemId', 'from', 'to']);
  const data = list.query.data as Pending | undefined;
  const create = can(user, 'qc.inward.create');
  const columns = [
    col.accessor('docNo', { header: 'GRN', cell: (c) => <Link className="font-mono text-xs underline" to={`/stores/grn/${c.row.original.docId}`}>{c.getValue()}</Link> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('vendorName', { header: 'Vendor' }),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('godown', { header: 'Godown', cell: (c) => `${c.getValue()}${c.row.original.location ? ` / ${c.row.original.location}` : ''}` }),
    col.accessor('qty', { header: 'Received', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom}`, meta: { align: 'right' } }),
    col.accessor('qcAcceptedQty', { header: 'Accepted', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('qcRejectedQty', { header: 'Rejected', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('pending', { header: 'Waiting for QC', cell: (c) => <strong>{formatNumber(c.getValue())}</strong>, meta: { align: 'right' } }),
    col.accessor('ageDays', { header: 'Age (days)', meta: { align: 'right' } }),
    ...(hide ? [] : [col.accessor('pendingAmount', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })]),
    ...(create ? [col.display({ id: 'go', header: '', cell: (c) => <Link className="text-xs underline" to={`/quality/inward/new?grnId=${c.row.original.docId}`}>Inspect (new GAM)</Link> })] : []),
  ];
  return (
    <>
      <PageHeader title="QC Pending" description="Goods received on QC hold and not yet accepted or rejected; the list shrinks as QC is done" />
      <Card className="mb-3 grid gap-3 sm:grid-cols-4">
        <Field label="Vendor" htmlFor="vendorId">
          <RefSelect<Ref> id="vendorId" endpoint="/masters/parties" searchable allowEmpty emptyLabel="All vendors" value={list.filters.vendorId} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('vendorId', v ?? '')} />
        </Field>
        <Field label="Item" htmlFor="itemId">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable allowEmpty emptyLabel="All items" value={list.filters.itemId} label={(i) => `${i.code} · ${i.name}`} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="GRN from" htmlFor="from"><Input id="from" type="date" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="GRN to" htmlFor="to"><Input id="to" type="date" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={[]} savedFilters={false} exportPermission="qc.inward.export" searchPlaceholder="Search item or GRN number" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Lines <strong>{data.summary.lines}</strong></span>
          <span>Waiting for QC <strong>{formatNumber(data.summary.pending)}</strong></span>
          {data.summary.pendingAmount !== undefined && <span>Value <strong>{formatINR(data.summary.pendingAmount)}</strong></span>}
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="Nothing is waiting for QC." />
    </>
  );
}
