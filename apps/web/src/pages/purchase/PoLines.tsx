import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { PO_STATUS_LABEL, PO_STATUSES, PoStatus } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Card, Field, Input } from '@/components/ui';
import { PageHeader } from '@/components/ui';
import { hidesCost } from '../stores/openingStockForm';
import { Ref } from './purchaseForm';
import { PoStatusBadge } from './purchaseUi';

interface PoLineRow {
  id: string; poId: string; docNo: string; docDate: string; status: PoStatus; vendorName: string; itemCode: string; itemName: string; uom: string;
  orderNo: string | null; indentNo: string | null; qty: number; grnQty: number; pending: number; dueDate: string | null; overdue: boolean; rate?: number; netRate?: number; amount?: number;
}
interface Lines extends Page<PoLineRow> { summary: { ordered: number; received: number; pending: number; overdue: number } }

const STATUS: FilterDef = { key: 'status', label: 'PO status', options: PO_STATUSES.map((s) => [s, PO_STATUS_LABEL[s]] as const) };
const PENDING: FilterDef = { key: 'pendingOnly', label: 'Pending', options: [['true', 'Still to receive']] };
const OVERDUE: FilterDef = { key: 'overdue', label: 'Overdue', options: [['true', 'Past the delivery date']] };
const col = createColumnHelper<PoLineRow>();

/**
 * /purchase/po-lines: the Purchase Lines View (08; 12 Stores "PO Item List"): every PO line of the branch and year with
 * vendor, item, ordered, received, pending, rate and delivery date; filters and export. A line past its delivery date
 * with quantity still to receive is marked overdue (in words, not only colour).
 */
export default function PoLines() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const list = useServerList<PoLineRow>('po-lines', '/purchase/po-lines', ['vendorId', 'itemId', 'status', 'pendingOnly', 'overdue', 'from', 'to']);
  const data = list.query.data as Lines | undefined;
  const columns = [
    col.accessor('docNo', { header: 'PO', cell: (c) => <Link className="font-mono text-xs underline" to={`/purchase/orders/${c.row.original.poId}`}>{c.getValue()}</Link> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('vendorName', { header: 'Vendor' }),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('orderNo', { header: 'Order', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('indentNo', { header: 'Indent', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor('qty', { header: 'Ordered', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom}`, meta: { align: 'right' } }),
    col.accessor('grnQty', { header: 'Received', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('pending', { header: 'Pending', cell: (c) => <strong>{formatNumber(c.getValue())}</strong>, meta: { align: 'right' } }),
    ...(hide ? [] : [col.accessor('rate', { header: 'Rate', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })]),
    col.accessor('dueDate', { header: 'Delivery date', cell: (c) => (c.getValue() ? <span className={c.row.original.overdue ? 'text-destructive' : ''}>{formatDate(c.getValue())}{c.row.original.overdue ? ' (overdue)' : ''}</span> : '—') }),
    col.accessor('status', { header: 'PO status', cell: (c) => <PoStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Purchase Lines View" description="Every purchase order line with ordered, received and pending quantity and its delivery date" />
      <Card className="mb-3 grid gap-3 sm:grid-cols-4">
        <Field label="Vendor" htmlFor="vendorId">
          <RefSelect<Ref & { isActive?: boolean }> id="vendorId" endpoint="/masters/parties" searchable allowEmpty emptyLabel="All vendors" value={list.filters.vendorId}
            label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('vendorId', v ?? '')} />
        </Field>
        <Field label="Item" htmlFor="itemId">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable allowEmpty emptyLabel="All items" value={list.filters.itemId}
            label={(i) => `${i.code} · ${i.name}`} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="PO dated from" htmlFor="from"><Input id="from" type="date" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="PO dated to" htmlFor="to"><Input id="to" type="date" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={[STATUS, PENDING, OVERDUE]} savedFilters={false} exportPermission="pur.po.export" searchPlaceholder="Search item, PO number or vendor" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Ordered <strong>{formatNumber(data.summary.ordered)}</strong></span>
          <span>Received <strong>{formatNumber(data.summary.received)}</strong></span>
          <span>Pending <strong>{formatNumber(data.summary.pending)}</strong></span>
          <span>Overdue lines <strong>{data.summary.overdue}</strong></span>
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No purchase order lines for these filters." />
    </>
  );
}
