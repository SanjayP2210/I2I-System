import { ColumnDef, createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { formatINR, formatNumber } from '@/lib/format';
import { Item } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ACTIVE_FILTER, APPROVAL_FILTER, ListTools } from '@/components/ListTools';
import { ActiveBadge, Button, PageHeader } from '@/components/ui';
import { ApprovalBadge } from '@/components/MasterApproval';

const col = createColumnHelper<Item>();
const FILTERS = [ACTIVE_FILTER, APPROVAL_FILTER];

export default function Items() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Item>('items', '/masters/items', FILTERS.map((f) => f.key));
  // The API already removes purchaseRate for these roles; the column is dropped so it does not show empty.
  const showCost = !isHidden(user, 'purchase_rate');

  const columns: ColumnDef<Item, any>[] = [
    col.accessor('code', { header: 'Code' }),
    col.accessor('name', { header: 'Name', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
    col.accessor((i) => i.uom.code, { id: 'uom', header: 'Unit' }),
    col.accessor((i) => i.hsn?.code ?? '', { id: 'hsn', header: 'HSN / SAC' }),
    col.accessor((i) => i.hsn?.tax.rate ?? null, { id: 'gst', header: 'GST %', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('salesRate', { header: 'Sales rate', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    ...(showCost ? [col.accessor('purchaseRate', { header: 'Purchase rate', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
    col.accessor('approvalStatus', { header: 'Approval', cell: (c) => <ApprovalBadge status={c.getValue()} /> }),
  ];

  return (
    <>
      <PageHeader
        title="Item Master"
        description="Products, raw materials and services"
        actions={can(user, 'mst.item.create') && <Link to="/masters/items/new"><Button><Plus className="h-4 w-4" /> New item</Button></Link>}
      />
      <ListTools list={list} filters={FILTERS} exportPermission="mst.item.export" searchPlaceholder="Search name or code" />
      <DataTable
        columns={columns}
        rows={list.query.data?.items ?? []}
        total={list.query.data?.total ?? 0}
        page={list.page}
        pageSize={list.pageSize}
        loading={list.query.isLoading}
        error={list.query.error}
        onPageChange={list.setPage}
        onRowClick={(i) => navigate(`/masters/items/${i.id}`)}
      />
    </>
  );
}
