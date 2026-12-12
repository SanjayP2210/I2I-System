import { createColumnHelper } from '@tanstack/react-table';
import { formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Card, Field, Input, PageHeader } from '@/components/ui';
import { Ref } from './qcForm';

interface Row { vendorId: string; vendorCode: string; vendorName: string; itemId: string; itemCode: string; itemName: string; reasonId: string; reasonName: string; rejections: number; qty: number; returnedQty: number; value?: number }
interface Summary extends Page<Row> { summary: { rejections: number; qty: number; value?: number } }
const col = createColumnHelper<Row>();

/** /quality/supplier-rejections: every rejection stored against the supplier, counted and summed by vendor, item and reason, with export. */
export default function SupplierRejections() {
  const list = useServerList<Row>('supplier-rejections', '/quality/rejection-memos/supplier-summary', ['vendorId', 'itemId', 'reasonId', 'from', 'to']);
  const data = list.query.data as Summary | undefined;
  const showValue = (data?.items ?? []).some((r) => r.value !== undefined);
  const columns = [
    col.accessor('vendorName', { header: 'Vendor' }),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('reasonName', { header: 'Reason' }),
    col.accessor('rejections', { header: 'Rejections', meta: { align: 'right' } }),
    col.accessor('qty', { header: 'Rejected quantity', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('returnedQty', { header: 'Returned', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    ...(showValue ? [col.accessor('value', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
  ];
  return (
    <>
      <PageHeader title="Supplier Rejections" description="Rejections by vendor, item and reason (every year of the branch; cancelled memos left out)" />
      <Card className="mb-3 grid gap-3 sm:grid-cols-5">
        <Field label="Vendor" htmlFor="vendorId">
          <RefSelect<Ref> id="vendorId" endpoint="/masters/parties" searchable allowEmpty emptyLabel="All vendors" value={list.filters.vendorId} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('vendorId', v ?? '')} />
        </Field>
        <Field label="Item" htmlFor="itemId">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable allowEmpty emptyLabel="All items" value={list.filters.itemId} label={(i) => `${i.code} · ${i.name}`} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="Reason" htmlFor="reasonId">
          <RefSelect<Ref> id="reasonId" endpoint="/quality/rejection-reasons" allowEmpty emptyLabel="All reasons" value={list.filters.reasonId} label={(r) => `${r.code} · ${r.name}`} onChange={(v) => list.setFilter('reasonId', v ?? '')} />
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={[]} savedFilters={false} exportPermission="qc.rejection_memo.export" searchPlaceholder="Search" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Rejections <strong>{data.summary.rejections}</strong></span>
          <span>Rejected quantity <strong>{formatNumber(data.summary.qty)}</strong></span>
          {data.summary.value !== undefined && <span>Value <strong>{formatINR(data.summary.value)}</strong></span>}
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No rejections for these filters." />
    </>
  );
}
