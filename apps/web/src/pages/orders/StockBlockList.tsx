import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { StockBlockRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, PageHeader } from '@/components/ui';
import { formatDateTime, formatNumber } from '@/lib/format';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: [['ACTIVE', 'Blocked'], ['RELEASED', 'Released']] };
const col = createColumnHelper<StockBlockRow>();
const columns = [
  col.accessor((r) => r.order?.docNo ?? '', { id: 'order', header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.order?.party.name ?? '', { id: 'party', header: 'Party' }),
  col.accessor((r) => `${r.item.code}: ${r.item.name}`, { id: 'item', header: 'Item' }),
  col.accessor((r) => r.line.seq, { id: 'line', header: 'Line' }),
  col.accessor('qty', { header: 'Blocked qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
  col.accessor('status', { header: 'Status', cell: (c) => <Badge tone={c.getValue() === 'ACTIVE' ? 'success' : 'neutral'}>{c.getValue() === 'ACTIVE' ? 'Blocked' : 'Released'}</Badge> }),
  col.accessor('createdAt', { header: 'Blocked on', cell: (c) => formatDateTime(c.getValue()) }),
  col.accessor('releaseReason', { header: 'Release reason', cell: (c) => c.getValue() ?? '—' }),
];

/**
 * /orders/stock-block: stock reserved for order lines in this branch and year. Blocks are made and released on the
 * order record. Free stock comes from the Phase 3 stock ledger; until then none is free, so nothing can be blocked.
 */
export default function StockBlockList() {
  const navigate = useNavigate();
  const list = useServerList<StockBlockRow>('stock-blocks', '/orders/stock-blocks', ['status']);
  return (
    <>
      <PageHeader title="Order Stock Block" description="Stock reserved for order lines; released automatically on hold, cancel or split. Open the order to block or release." />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search order or item" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => r.order && navigate(`/orders/${r.order.id}`)}
        empty="No stock blocked in this branch and year." />
    </>
  );
}
