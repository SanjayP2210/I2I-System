import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ColumnDef, createColumnHelper } from '@tanstack/react-table';
import { CONSUMPTION_GROUPS, MIN_MAX_STATUSES, stockAgeBuckets, parseStockAgeBuckets } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { hidesCost } from './openingStockForm';

export type StockReportKind = 'valuation' | 'ageing' | 'non-moving' | 'consumption' | 'min-max';
type Row = Record<string, any> & { itemId: string; itemCode: string; itemName: string; uom: string | null };
type Report = Page<Row> & { summary: Record<string, any> };

const COMMON = ['godownId', 'itemGroup', 'itemId', 'asOf'];
const KINDS: Record<StockReportKind, { title: string; description: string; keys: string[]; filters: FilterDef[]; empty: string }> = {
  valuation: { title: 'Stock Valuation', description: 'Stock by item as on a date, valued by the company\'s valuation method', keys: COMMON, filters: [], empty: 'No stock for these filters.' },
  ageing: { title: 'Stock Ageing', description: 'Stock held on a date, aged from its receipts (oldest goes out first)', keys: [...COMMON, 'buckets'], filters: [], empty: 'No stock for these filters.' },
  'non-moving': {
    title: 'Non-moving Stock', description: 'Items with stock and no movement for a number of days', keys: [...COMMON, 'days'],
    filters: [{ key: 'days', label: 'Days', options: [['30', 'No movement for 30 days'], ['60', '60 days'], ['90', '90 days (default)'], ['180', '180 days'], ['365', '365 days']] }],
    empty: 'Every item with stock moved within this period.',
  },
  consumption: {
    title: 'Item Consumption', description: 'Material issued to production less what came back unused, for a period', keys: [...COMMON, 'from', 'to', 'groupBy', 'jobCardId', 'orderId', 'prodOrderId'],
    filters: [{ key: 'groupBy', label: 'Group by', options: CONSUMPTION_GROUPS.map((g) => [g, g === 'item' ? 'By item' : g === 'jobCard' ? 'By job card and item' : 'By order and item'] as const) }],
    empty: 'Nothing was issued to production in this period.',
  },
  'min-max': {
    title: 'Min and Max Report', description: 'Items against their minimum and maximum stock levels, with the order quantity suggested', keys: [...COMMON, 'status'],
    filters: [{ key: 'status', label: 'Status', options: Object.entries(MIN_MAX_STATUSES) }], empty: 'No stock levels are set for these filters (Minimum Stock Levels page).',
  },
};

const col = createColumnHelper<Row>();
const num = (id: string, header: string) => col.accessor(id, { header, cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } });
const inr = (id: string, header: string) => col.accessor(id, { header, cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } });
const itemCol = col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> });
const groupCol = col.accessor('itemGroup', { header: 'Group', cell: (c) => c.getValue() ?? '—' });

/**
 * /stores/stock/valuation, /ageing, /non-moving, /consumption, /min-max (07 D; 12 Stores "Stock Reports hub", "Item
 * Master With Min/Max Qty"): read from the stock ledger of the working branch. Filters godown, item group, item and
 * as-on date (plus each report's own), totals, export. A role that hides the purchase rate sees quantities only.
 */
export default function StockReport({ kind }: { kind: StockReportKind }) {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const navigate = useNavigate();
  const k = KINDS[kind];
  const list = useServerList<Row>(`stock-${kind}`, `/stores/stock/${kind}`, k.keys);
  const data = list.query.data as Report | undefined;
  const f = list.filters as Record<string, string | undefined>;
  const raise = useMutation({
    mutationFn: (keys: string[]) => api<{ indents: { id: string }[] }>('/purchase/shortage/indents', { method: 'POST', json: { lines: keys.map((key) => ({ key })) } }),
    onSuccess: (r) => r.indents[0] && navigate(`/purchase/indents/${r.indents[0].id}`),
  });
  const edges = parseStockAgeBuckets(f.buckets) ?? [];

  let columns: ColumnDef<Row, any>[] = [];
  if (kind === 'valuation') columns = [itemCol, groupCol, num('qty', 'Quantity'), num('usableQty', 'Usable'), ...(hide ? [] : [inr('rate', 'Rate'), inr('value', 'Value')])];
  if (kind === 'ageing') {
    columns = [itemCol, groupCol, num('qty', 'Quantity'), ...(hide ? [] : [inr('value', 'Value')]), num('oldestDays', 'Oldest (days)'),
      ...stockAgeBuckets(edges).map((b) => col.accessor((r) => r.buckets?.[b.key]?.qty ?? 0, { id: b.key, header: b.label, cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }))];
  }
  if (kind === 'non-moving') columns = [itemCol, groupCol, num('qty', 'Quantity'), col.accessor('lastMove', { header: 'Last movement', cell: (c) => c.getValue() ?? 'Never' }), col.accessor('lastIn', { header: 'Last receipt', cell: (c) => c.getValue() ?? '—' }), col.accessor('lastOut', { header: 'Last issue', cell: (c) => c.getValue() ?? '—' }), num('daysIdle', 'Days idle'), ...(hide ? [] : [inr('value', 'Value')])];
  if (kind === 'consumption') {
    columns = [
      ...(f.groupBy === 'jobCard' ? [col.accessor('jobCardNo', { header: 'Job card', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}</span> })] : []),
      ...(f.groupBy === 'order' ? [col.accessor('orderNo', { header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}</span> })] : []),
      itemCol, groupCol, num('issuedQty', 'Issued'), num('returnedQty', 'Returned'), num('consumedQty', 'Consumed'), ...(hide ? [] : [inr('rate', 'Rate'), inr('value', 'Value')]),
    ];
  }
  if (kind === 'min-max') {
    columns = [itemCol, col.accessor('godownCode', { header: 'Godown', cell: (c) => c.getValue() ?? 'All' }), num('minQty', 'Minimum'), num('maxQty', 'Maximum'), num('stock', 'Stock'), num('onOrder', 'On PO'), num('onIndent', 'On indent'),
      col.accessor('statusLabel', { header: 'Status', cell: (c) => <span className={c.row.original.status === 'BELOW_MIN' ? 'font-medium text-destructive' : c.row.original.status === 'ABOVE_MAX' ? 'text-amber-700' : ''}>{c.getValue()}</span> }),
      num('suggestedQty', 'Suggested order'), ...(hide ? [] : [inr('stockValue', 'Stock value')])];
  }
  const s = data?.summary;
  const toRaise = (data?.items ?? []).filter((r) => r.suggestedQty > 0).map((r) => r.indentKey as string);

  return (
    <>
      <PageHeader title={k.title} description={k.description} />
      <Card className="mb-3 grid gap-3 sm:grid-cols-4">
        <Field label="Godown" htmlFor="godownId"><RefSelect id="godownId" endpoint="/masters/godowns" value={f.godownId} allowEmpty emptyLabel="All godowns" onChange={(v) => list.setFilter('godownId', v ?? '')} label={(g: any) => `${g.code} · ${g.name}`} /></Field>
        <Field label="Item" htmlFor="itemId"><RefSelect id="itemId" endpoint="/masters/items" searchable value={f.itemId} allowEmpty emptyLabel="All items" onChange={(v) => list.setFilter('itemId', v ?? '')} label={(i: any) => `${i.code} · ${i.name}`} /></Field>
        <Field label="Item group" htmlFor="itemGroup"><Input id="itemGroup" defaultValue={f.itemGroup ?? ''} onBlur={(e) => list.setFilter('itemGroup', e.target.value.trim())} /></Field>
        {kind === 'consumption' ? (
          <div className="grid grid-cols-2 gap-2">
            <Field label="From" htmlFor="from"><Input id="from" type="date" value={f.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
            <Field label="To" htmlFor="to"><Input id="to" type="date" value={f.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
          </div>
        ) : (
          <Field label="As on" htmlFor="asOf"><Input id="asOf" type="date" value={f.asOf ?? ''} onChange={(e) => list.setFilter('asOf', e.target.value)} /></Field>
        )}
        {kind === 'ageing' && <Field label="Buckets (days)" htmlFor="buckets"><Input id="buckets" placeholder="30,60,90,180" defaultValue={f.buckets ?? ''} onBlur={(e) => list.setFilter('buckets', e.target.value.trim())} /></Field>}
      </Card>
      <ListTools list={list} filters={k.filters} exportPermission="sto.stock_report.export" savedFilters={false} searchPlaceholder="Search item code or name" />
      {s && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap items-center gap-6 text-sm">
          {s.methodLabel && <span>Method <strong>{s.methodLabel}</strong></span>}
          {s.totalQty !== undefined && <span>Quantity <strong>{formatNumber(s.totalQty)}</strong></span>}
          {s.usableQty !== undefined && <span>Usable <strong>{formatNumber(s.usableQty)}</strong></span>}
          {s.consumedQty !== undefined && <span>Issued <strong>{formatNumber(s.issuedQty)}</strong> · Returned <strong>{formatNumber(s.returnedQty)}</strong> · Consumed <strong>{formatNumber(s.consumedQty)}</strong></span>}
          {s.belowMin !== undefined && <span>Below minimum <strong>{s.belowMin}</strong> · Above maximum <strong>{s.aboveMax}</strong></span>}
          {Array.isArray(s.buckets) && s.buckets.map((b: any) => <span key={b.key}>{b.label} <strong>{formatNumber(b.qty)}</strong></span>)}
          {!hide && (s.totalValue ?? s.value ?? s.stockValue) !== undefined && <span>Value <strong>{formatINR(s.totalValue ?? s.value ?? s.stockValue)}</strong></span>}
          {kind === 'min-max' && can(user, 'pur.indent.create') && toRaise.length > 0 && (
            <Button size="sm" disabled={raise.isPending} onClick={() => raise.mutate(toRaise)}>Raise indent for the {toRaise.length} item{toRaise.length > 1 ? 's' : ''} below minimum on this page</Button>
          )}
        </Card></div>
      )}
      <SaveError error={raise.error} />
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage}
        onRowClick={(r) => (kind === 'consumption' && r.jobCardId ? navigate(`/production/job-cards/${r.jobCardId}`) : navigate(`/stores/item-ledger?itemId=${r.itemId}`))} empty={k.empty} />
    </>
  );
}
