import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useQuery } from '@tanstack/react-query';
import { STOCK_TYPE_CODES, STOCK_TYPES, StockType } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Badge, Card, Field, Input, PageHeader } from '@/components/ui';
import { hidesCost } from './openingStockForm';
import { Ref, StockTypeBadge } from './storesUi';

export interface LedgerRow {
  id: string; txnDate: string; docType: string; docId: string; docNo: string | null; voucherCode: string; voucherName: string;
  qtyIn: number; qtyOut: number; balance: number; stockType: StockType; godownCode: string; locationCode: string | null; reversal: boolean; remarks: string | null;
  rate?: number; value?: number;
}
interface Ledger extends Page<LedgerRow> {
  summary: { item: Ref & { uom: string | null }; from: string | null; to: string | null; opening: number; totalIn: number; totalOut: number; closing: number };
}

const TYPE: FilterDef = { key: 'stockType', label: 'Stock type', options: STOCK_TYPE_CODES.map((t) => [t, STOCK_TYPES[t]] as const) };
const col = createColumnHelper<LedgerRow>();

/** Where a ledger row's document opens, for the screens built so far. */
export const DOC_PATH: Record<string, string> = {
  'sto.opening_stock': '/stores/opening-stock', 'sto.stock_journal': '/stores/stock-journal', 'dis.challan': '/dispatch/challans', 'dis.invoice': '/dispatch/invoices',
};

/**
 * /stores/item-ledger?itemId=: the drill-down from the Stock Statement (3a-2). One item's stock ledger rows in the
 * branch (the working year unless dates are given), each with in, out and the balance after it, with godown,
 * location, stock type, voucher type and date filters and an export. A role that hides the purchase rate sees no rate
 * or value.
 */
export default function ItemLedger() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const list = useServerList<LedgerRow>('item-ledger', '/stores/item-ledger', ['itemId', 'godownId', 'locationId', 'stockType', 'voucherTypeId', 'from', 'to']);
  const itemId = list.filters.itemId;
  const branchId = user?.context.branch?.id;
  const godowns = useQuery({ queryKey: ['/masters/godowns', 'filter', branchId], queryFn: () => api<Page<Ref>>(`/masters/godowns?pageSize=100${branchId ? `&branchId=${branchId}` : ''}`) });
  const vouchers = useQuery({ queryKey: ['/masters/voucher-types', 'filter'], queryFn: () => api<Page<Ref>>('/masters/voucher-types?pageSize=100') });
  const GODOWN: FilterDef = { key: 'godownId', label: 'Godown', options: (godowns.data?.items ?? []).map((g) => [g.id, `${g.code} · ${g.name}`] as const) };
  const VOUCHER: FilterDef = { key: 'voucherTypeId', label: 'Voucher type', options: (vouchers.data?.items ?? []).map((v) => [v.id, `${v.code} · ${v.name}`] as const) };
  const data = itemId ? (list.query.data as Ledger | undefined) : undefined;
  const columns = [
    col.accessor('txnDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('voucherCode', { header: 'Voucher', cell: (c) => <span title={c.row.original.voucherName}>{c.getValue()}</span> }),
    col.accessor('docNo', {
      header: 'Document',
      cell: (c) => {
        const r = c.row.original;
        const to = DOC_PATH[r.docType];
        const label = r.docNo ?? '—';
        return <span>{to ? <Link className="font-mono text-xs text-primary underline" to={`${to}/${r.docId}`}>{label}</Link> : <span className="font-mono text-xs">{label}</span>}{r.reversal && <Badge tone="neutral">Reversal</Badge>}</span>;
      },
    }),
    col.accessor('qtyIn', { header: 'In', cell: (c) => (c.getValue() ? formatNumber(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('qtyOut', { header: 'Out', cell: (c) => (c.getValue() ? formatNumber(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('balance', { header: 'Balance', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('stockType', { header: 'Type', cell: (c) => <StockTypeBadge type={c.getValue()} /> }),
    col.accessor('godownCode', { header: 'Godown' }),
    col.accessor('locationCode', { header: 'Location', cell: (c) => c.getValue() ?? 'Whole godown' }),
    ...(hide ? [] : [
      col.accessor('rate', { header: 'Rate', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
      col.accessor('value', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    ]),
  ];
  return (
    <>
      <PageHeader title={data ? `Item Ledger: ${data.summary.item.code}` : 'Item Ledger'}
        description={data ? `${data.summary.item.name} · every stock movement in this branch with the balance after it` : 'Choose an item to see its stock movements'}
        actions={<Link to="/stores/stock-statement" className="text-sm text-primary underline">Back to Stock Statement</Link>} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Item" htmlFor="itemId" className="min-w-72">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable value={itemId ?? ''} label={(r) => `${r.code} · ${r.name}`}
            current={data ? { ...data.summary.item } : null} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </div>
      {itemId && (
        <>
          <ListTools list={list} filters={[GODOWN, TYPE, VOUCHER]} exportPermission="sto.stock.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
          {data && (
            <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
              <span>Opening <strong>{formatNumber(data.summary.opening)}</strong></span>
              <span>In <strong>{formatNumber(data.summary.totalIn)}</strong></span>
              <span>Out <strong>{formatNumber(data.summary.totalOut)}</strong></span>
              <span>Closing <strong>{formatNumber(data.summary.closing)} {data.summary.item.uom ?? ''}</strong></span>
              {data.summary.from && <span className="text-muted-foreground">{formatDate(data.summary.from)} to {formatDate(data.summary.to)}</span>}
            </Card></div>
          )}
          <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
            loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No stock movements of this item for these filters." />
        </>
      )}
    </>
  );
}
