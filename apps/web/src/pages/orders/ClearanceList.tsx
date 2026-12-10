import { useNavigate } from 'react-router-dom';
import { OrderRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { orderColumns } from './ordersUi';

const CLEARANCE: FilterDef = { key: 'clearance', label: 'Clearance', options: [['pending', 'Waiting for clearance'], ['cleared', 'Cleared']] };

/** /orders/clearance: Order Clearance worklist (gate 1). Clearing happens on the order record. */
export default function ClearanceList() {
  const navigate = useNavigate();
  const list = useServerList<OrderRow>('orders-clearance', '/orders/clearance', ['clearance']);
  return (
    <>
      <PageHeader title="Order Clearance" description="Authorised orders waiting for order control to confirm payment terms and the advance. Open one to clear it." />
      <ListTools list={list} filters={[CLEARANCE]} savedFilters={false} searchPlaceholder="Search number, customer PO or party" />
      <DataTable columns={orderColumns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/orders/${r.id}`)}
        empty="Nothing waiting for clearance in this branch and year." />
    </>
  );
}
