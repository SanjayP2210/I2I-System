import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate } from '@/lib/format';
import { OrderBomRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { OrderStatusBadge } from '../orders/ordersUi';
import { OrderBomBadge } from './productionUi';

const MISSING: FilterDef = { key: 'missing', label: 'BOM', options: [['true', 'No BOM yet']] };
const col = createColumnHelper<OrderBomRow>();
const columns = [
  col.accessor('docNo', { header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
  col.accessor((r) => r.products.map((p) => p.code).join(', '), { id: 'products', header: 'Products', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('deliveryDate', { header: 'Delivery', cell: (c) => (c.getValue() ? formatDate(c.getValue()!) : '—') }),
  col.accessor('status', { header: 'Order status', cell: (c) => <OrderStatusBadge status={c.getValue()} /> }),
  col.accessor('bomStatus', { header: 'BOM', cell: (c) => <OrderBomBadge status={c.getValue()} /> }),
];

/** /production/order-boms: authorised orders with their BOM status, so Design sees which orders still lack one. */
export default function OrderBomList() {
  const navigate = useNavigate();
  const list = useServerList<OrderBomRow>('order-boms', '/production/order-boms', ['missing']);
  return (
    <>
      <PageHeader title="Order BOMs" description="Each authorised order's copy of the master BOMs. Red: no BOM yet. Design changes it here for that customer only." />
      <ListTools list={list} filters={[MISSING]} savedFilters={false} searchPlaceholder="Search order number or party" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/production/order-boms/${r.id}`)}
        empty="No authorised orders in this branch and year." />
    </>
  );
}
