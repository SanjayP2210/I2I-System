import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate } from '@/lib/format';
import { OrderRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { OrderStatusBadge } from './ordersUi';
import { OrderBomBadge } from '../production/productionUi';

const pair = (a?: string | null, b?: string | null) => (a || b ? `${a ? formatDate(a) : '—'} to ${b ? formatDate(b) : '—'}` : '—');
const col = createColumnHelper<OrderRow>();
const columns = [
  col.accessor('docNo', { header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
  col.accessor('deliveryDate', {
    header: 'Delivery',
    // Red when overdue (12 Stores reference, Production Planning NEW), with the word as well as the colour.
    cell: (c) => { const v = c.getValue(); if (!v) return '—'; const late = v.slice(0, 10) < new Date().toISOString().slice(0, 10); return <span className={late ? 'text-red-700' : ''}>{formatDate(v)}{late ? ' (overdue)' : ''}</span>; },
  }),
  col.accessor((r) => pair(r.designStart, r.designEnd), { id: 'design', header: 'Design' }),
  col.accessor((r) => pair(r.purchaseStart, r.purchaseEnd), { id: 'purchase', header: 'Purchase' }),
  col.accessor((r) => pair(r.productionStart, r.productionEnd), { id: 'production', header: 'Production' }),
  col.accessor('bomStatus', { header: 'BOM', cell: (c) => <OrderBomBadge status={c.getValue()} /> }),
  col.accessor('prodOrders', { header: 'Prod. orders', meta: { align: 'right' } }),
  col.accessor('status', { header: 'Status', cell: (c) => <OrderStatusBadge status={c.getValue()} /> }),
];

/** /orders/planning: Production Planning board: cleared orders in planning with their design, purchase and production dates. */
export default function PlanningList() {
  const navigate = useNavigate();
  const list = useServerList<OrderRow>('orders-planning', '/orders/planning');
  return (
    <>
      <PageHeader title="Production Planning" description="Cleared orders in planning. Open one to set its design, purchase and production dates and raise its production order." />
      <ListTools list={list} savedFilters={false} searchPlaceholder="Search number, customer PO or party" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/orders/${r.id}`)}
        empty="No orders in planning. Order Clearance clears an order; then Move to planning on the order." />
    </>
  );
}
