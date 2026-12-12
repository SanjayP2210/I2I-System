import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useAuth } from '@/lib/auth';
import { formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Card, PageHeader } from '@/components/ui';
import { hidesCost } from './openingStockForm';

interface Row {
  source: 'JOB_CARD' | 'PROD_ORDER'; jobCardId: string | null; jobCardNo: string | null; prodOrderId: string | null; prodOrderNo: string | null; orderNo: string | null; partyName: string | null;
  itemId: string; itemCode: string; itemName: string; uom: string | null; issued: number; returned: number; consumed: number; wip: number; rate?: number; value?: number;
}
interface Wip extends Page<Row> { summary: { wipQty: number; wipValue?: number } }

const ALL: FilterDef = { key: 'all', label: 'Rows', options: [['true', 'Include rows with nothing left in WIP']] };
const col = createColumnHelper<Row>();

/**
 * /stores/wip (12 Stores report "Stock in WIP"): material out on the shop floor by job card (or production order) and
 * item: issued less returned less what the quantity produced consumed by the BOM. A role that hides the purchase rate
 * sees quantities only, also in the export.
 */
export default function StockInWip() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const navigate = useNavigate();
  const list = useServerList<Row>('wip', '/stores/wip', ['jobCardId', 'prodOrderId', 'orderId', 'itemId', 'all']);
  const data = list.query.data as Wip | undefined;
  const columns = [
    col.accessor((r) => r.jobCardNo ?? '—', { id: 'jobCard', header: 'Job card', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor((r) => r.prodOrderNo ?? '—', { id: 'prodOrder', header: 'Production order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor((r) => (r.orderNo ? `${r.orderNo} · ${r.partyName ?? ''}` : '—'), { id: 'order', header: 'Order' }),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('issued', { header: 'Issued', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('returned', { header: 'Returned', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('consumed', { header: 'Consumed', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('wip', { header: 'In WIP', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom ?? ''}`, meta: { align: 'right' } }),
    ...(hide ? [] : [
      col.accessor('rate', { header: 'Rate', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
      col.accessor('value', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    ]),
  ];
  return (
    <>
      <PageHeader title="Stock in WIP" description="Material issued to job cards and production orders, less returns and what production consumed by the BOM" />
      <ListTools list={list} filters={[ALL]} exportPermission="sto.stock.export" searchPlaceholder="Search item, job card or production order" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>In WIP <strong>{formatNumber(data.summary.wipQty)}</strong></span>
          {!hide && data.summary.wipValue !== undefined && <span>Value <strong>{formatINR(data.summary.wipValue)}</strong></span>}
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage}
        onRowClick={(r) => r.jobCardId && navigate(`/production/job-cards/${r.jobCardId}`)} empty="Nothing is in WIP for these filters." />
    </>
  );
}
