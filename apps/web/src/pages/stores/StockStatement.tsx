import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useQuery } from '@tanstack/react-query';
import { STOCK_TYPE_CODES, STOCK_TYPES, StockType } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, Card, Field, Input, PageHeader } from '@/components/ui';
import { hidesCost } from './openingStockForm';
import { Ref, StockTypeBadge } from './storesUi';

interface Row {
  itemId: string; itemCode: string; itemName: string; uom: string | null; godownCode: string; godownName: string;
  locationCode: string | null; locationName: string | null; rejectedLocation: boolean; stockType: StockType; usable: boolean; qty: number; rate?: number; value?: number;
}
interface Statement extends Page<Row> { summary: { totalQty: number; usableQty: number; totalValue?: number } }

const TYPE: FilterDef = { key: 'stockType', label: 'Stock type', options: STOCK_TYPE_CODES.map((t) => [t, STOCK_TYPES[t]] as const) };
const USABLE: FilterDef = { key: 'usableOnly', label: 'Usable', options: [['true', 'Usable stock only']] };
const col = createColumnHelper<Row>();

/**
 * /stores/stock-statement: stock of the branch by item, godown, location and stock type, as on a date, read from the
 * stock ledger and valued by the company's method (FIFO or weighted average). QC hold stock and stock in a
 * rejected-stock location are shown but are not usable. A role that hides the purchase rate sees no rate or value.
 */
export default function StockStatement() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const navigate = useNavigate();
  const list = useServerList<Row>('stock-statement', '/stores/stock-statement', ['godownId', 'stockType', 'usableOnly', 'asOf', 'itemId', 'locationId']);
  const godowns = useQuery({
    queryKey: ['/masters/godowns', 'filter', user?.context.branch?.id],
    queryFn: () => api<Page<Ref>>(`/masters/godowns?pageSize=100${user?.context.branch ? `&branchId=${user.context.branch.id}` : ''}`),
  });
  const GODOWN: FilterDef = { key: 'godownId', label: 'Godown', options: (godowns.data?.items ?? []).map((g) => [g.id, `${g.code} · ${g.name}`] as const) };
  const data = list.query.data as Statement | undefined;
  const columns = [
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs text-primary underline">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('godownCode', { header: 'Godown' }),
    col.accessor('locationCode', { header: 'Location', cell: (c) => (c.getValue() ? <span>{c.getValue()}{c.row.original.rejectedLocation && <Badge tone="danger">Rejected stock</Badge>}</span> : 'Whole godown') }),
    col.accessor('stockType', { header: 'Stock type', cell: (c) => <StockTypeBadge type={c.getValue()} /> }),
    col.accessor('usable', { header: 'Usable', cell: (c) => (c.getValue() ? 'Yes' : 'No') }),
    col.accessor('qty', { header: 'Quantity', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom ?? ''}`, meta: { align: 'right' } }),
    ...(hide ? [] : [
      col.accessor('rate', { header: 'Rate', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
      col.accessor('value', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    ]),
  ];
  return (
    <>
      <PageHeader title="Stock Statement" description="Stock by item, godown, location and stock type from the stock ledger; QC hold and rejected stock are not usable. Open a row for the item's ledger." />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Stock as on" htmlFor="asOf"><Input id="asOf" type="date" className="w-auto" value={list.filters.asOf ?? ''} onChange={(e) => list.setFilter('asOf', e.target.value)} /></Field>
      </div>
      <ListTools list={list} filters={[GODOWN, TYPE, USABLE]} exportPermission="sto.stock.export" searchPlaceholder="Search item code or name" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Total quantity <strong>{formatNumber(data.summary.totalQty)}</strong></span>
          <span>Usable <strong>{formatNumber(data.summary.usableQty)}</strong></span>
          {!hide && data.summary.totalValue !== undefined && <span>Value <strong>{formatINR(data.summary.totalValue)}</strong></span>}
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage}
        onRowClick={(r) => navigate(`/stores/item-ledger?itemId=${r.itemId}`)} empty="No stock in this branch for these filters." />
    </>
  );
}
