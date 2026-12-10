import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { OrderRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { orderColumns, ORDER_STATUS_FILTER, ORDER_TYPE_FILTER } from './ordersUi';

const DRAFT: FilterDef = { key: 'draft', label: 'Draft', options: [['true', 'Drafts from quotations'], ['false', 'Booked']] };

/** /orders: the branch and year chosen at sign-in; Sales users see their own parties' orders. */
export default function OrdersList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const filters = [ORDER_STATUS_FILTER, ORDER_TYPE_FILTER, DRAFT];
  const list = useServerList<OrderRow>('orders', '/orders', filters.map((f) => f.key));
  return (
    <>
      <PageHeader title="Orders" description="Customer orders: booked, authorised, cleared, then planned"
        actions={can(user, 'ord.order.create') && <Link to="/orders/new"><Button><Plus className="h-4 w-4" /> New order</Button></Link>} />
      <ListTools list={list} filters={filters} exportPermission="ord.order.export" searchPlaceholder="Search number, customer PO or party" />
      <DataTable columns={orderColumns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/orders/${r.id}`)}
        empty="No orders in this branch and year yet. An accepted quotation becomes a draft order here." />
    </>
  );
}
