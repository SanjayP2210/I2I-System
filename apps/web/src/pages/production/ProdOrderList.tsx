import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import { PROD_STATUS_LABEL, PROD_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatNumber } from '@/lib/format';
import { ProdOrderRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { OrderStatusBadge } from '../orders/ordersUi';
import { ProdStatusBadge } from './productionUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: PROD_STATUSES.map((s) => [s, PROD_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<ProdOrderRow>();
const columns = [
  col.accessor('docNo', { header: 'Production no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.order.docNo, { id: 'order', header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.order.party.name, { id: 'party', header: 'Party' }),
  col.accessor((r) => `${r.item.code}: ${r.item.name}`, { id: 'item', header: 'Product' }),
  col.accessor((r) => `${formatNumber(r.completedQty)} / ${formatNumber(r.qty)} ${r.uom.code}`, { id: 'qty', header: 'Made / Qty', meta: { align: 'right' } }),
  col.accessor('plannedEnd', { header: 'Planned end', cell: (c) => (c.getValue() ? formatDate(c.getValue()!) : '—') }),
  col.accessor('status', { header: 'Status', cell: (c) => <ProdStatusBadge status={c.getValue()} started={Number(c.row.original.completedQty) > 0} /> }),
  col.accessor((r) => r.order.status, { id: 'orderStatus', header: 'Order status', cell: (c) => <OrderStatusBadge status={c.getValue()} /> }),
];

/** /production/orders: Production Order List (S.O. Production against cleared orders). */
export default function ProdOrderList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<ProdOrderRow>('prod-orders', '/production/orders', ['status']);
  return (
    <>
      <PageHeader title="Production Orders" description="Production orders against cleared orders in planning: approved, then progress until complete"
        actions={can(user, 'prd.order.create') && <Link to="/production/orders/new"><Button><Plus className="h-4 w-4" /> New production order</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search production no, order no or product" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/production/orders/${r.id}`)}
        empty="No production orders in this branch and year." />
    </>
  );
}
