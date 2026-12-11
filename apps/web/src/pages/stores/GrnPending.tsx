import { Link, Navigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { GRN_PENDING_VIEW_CODES, GRN_PENDING_VIEWS, GrnPendingView } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { hidesCost } from './openingStockForm';
import { Ref } from './storesUi';

interface Row {
  id: string; docId: string; docNo: string; docDate: string; vendorName: string; itemCode: string; itemName: string; uom: string; qty: number; pending: number;
  receivedQty?: number; dueDate?: string | null; overdue?: boolean; voucher?: string; refNo?: string | null; poNo?: string | null; godown?: string; location?: string | null;
  ageDays?: number; qcRejectedQty?: number; billedQty?: number; rate?: number; pendingAmount?: number;
}
interface Pending extends Page<Row> { summary: { lines: number; pending: number; pendingAmount?: number } }
const OVERDUE: FilterDef = { key: 'overdue', label: 'Overdue', options: [['true', 'Past the delivery date']] };
const col = createColumnHelper<Row>();

/**
 * /stores/grn-pending: GRN and Pending Views (07 D): pending PO items by vendor, GRNs waiting for QC (with age) and GRNs
 * not yet billed; filters and export. Rates and amounts only for roles that see the purchase rate.
 */
export default function GrnPending() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const list = useServerList<Row>('grn-pending', '/stores/grn-pending', ['view', 'vendorId', 'itemId', 'from', 'to', 'overdue']);
  const view = (list.filters.view || 'po') as GrnPendingView;
  const data = list.query.data as Pending | undefined;
  const isPo = view === 'po';
  const columns = [
    ...(isPo ? [col.accessor('vendorName', { header: 'Vendor' })] : []),
    col.accessor('docNo', { header: isPo ? 'PO' : 'GRN', cell: (c) => <Link className="font-mono text-xs underline" to={`${isPo ? '/purchase/orders' : '/stores/grn'}/${c.row.original.docId}`}>{c.getValue()}</Link> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    ...(isPo ? [] : [col.accessor('vendorName', { header: 'Vendor' }), col.accessor('refNo', { header: 'Ref no', cell: (c) => c.getValue() ?? '—' })]),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('qty', { header: isPo ? 'Ordered' : 'Received', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom}`, meta: { align: 'right' } }),
    ...(isPo ? [col.accessor('receivedQty', { header: 'Received', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } })] : []),
    ...(view === 'bill' ? [col.accessor('billedQty', { header: 'Billed', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('pending', { header: isPo ? 'Pending' : view === 'qc' ? 'Waiting for QC' : 'To bill', cell: (c) => <strong>{formatNumber(c.getValue())}</strong>, meta: { align: 'right' } }),
    ...(isPo ? [col.accessor('dueDate', { header: 'Delivery date', cell: (c) => (c.getValue() ? `${formatDate(c.getValue())}${c.row.original.overdue ? ' (overdue)' : ''}` : '—') })] : []),
    ...(view === 'qc' ? [col.accessor('ageDays', { header: 'Age (days)', meta: { align: 'right' } })] : []),
    ...(hide ? [] : [col.accessor('pendingAmount', { header: 'Pending amount', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })]),
  ];
  if (!list.filters.view) return <Navigate to="?view=po" replace />;
  return (
    <>
      <PageHeader title="GRN and Pending Views" description="What is still to receive, to inspect and to bill" />
      <div className="mb-3 flex flex-wrap gap-2" role="tablist">
        {GRN_PENDING_VIEW_CODES.map((v) => <Button key={v} size="sm" role="tab" aria-selected={v === view} variant={v === view ? 'primary' : 'secondary'} onClick={() => list.setFilter('view', v)}>{GRN_PENDING_VIEWS[v]}</Button>)}
      </div>
      <Card className="mb-3 grid gap-3 sm:grid-cols-4">
        <Field label="Vendor" htmlFor="vendorId">
          <RefSelect<Ref> id="vendorId" endpoint="/masters/parties" searchable allowEmpty emptyLabel="All vendors" value={list.filters.vendorId} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('vendorId', v ?? '')} />
        </Field>
        <Field label="Item" htmlFor="itemId">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable allowEmpty emptyLabel="All items" value={list.filters.itemId} label={(i) => `${i.code} · ${i.name}`} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="Dated from" htmlFor="from"><Input id="from" type="date" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="Dated to" htmlFor="to"><Input id="to" type="date" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={isPo ? [OVERDUE] : []} savedFilters={false} exportPermission="sto.grn.export" searchPlaceholder="Search item or document number" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Lines <strong>{data.summary.lines}</strong></span>
          <span>Pending quantity <strong>{formatNumber(data.summary.pending)}</strong></span>
          {data.summary.pendingAmount !== undefined && <span>Pending amount <strong>{formatINR(data.summary.pendingAmount)}</strong></span>}
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="Nothing pending for these filters." />
    </>
  );
}
