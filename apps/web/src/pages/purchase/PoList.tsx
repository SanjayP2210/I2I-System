import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { PO_STATUS_LABEL, PO_STATUSES, PO_TYPES, PoType } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { PoRow } from './poForm';
import { PoStatusBadge } from './purchaseUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: PO_STATUSES.map((s) => [s, PO_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<PoRow>();

/**
 * /purchase/orders: purchase orders of the branch and year (12 Stores "Purchase Order" list). ?status=SB (the sidebar's
 * PO Pending Authorisation, /purchase/orders/pending) lists submitted POs, oldest first, with the role each waits for.
 */
export default function PoList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<PoRow>('po', '/purchase/orders', ['status', 'vendorId']);
  const pending = list.filters.status === 'SB';
  const rows = list.query.data?.items ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const columns = [
    col.accessor('docNo', { header: 'PO number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.vendor.name, { id: 'vendor', header: 'Vendor' }),
    col.accessor('poType', { header: 'Type', cell: (c) => PO_TYPES[c.getValue() as PoType] ?? c.getValue() }),
    col.accessor('refNo', { header: 'Ref no', cell: (c) => c.getValue() ?? '—' }),
    col.accessor((r) => r.order?.docNo ?? '', { id: 'order', header: 'Order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor('machineDetails', { header: 'Machine', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('requiredDate', {
      header: 'Required by',
      // Red when overdue and not yet received (12 Stores: Req Date red when overdue); the word says it too.
      cell: (c) => (c.getValue() ? <span className={c.getValue()!.slice(0, 10) < today && c.row.original.status === 'AU' ? 'text-destructive' : ''}>{formatDate(c.getValue())}{c.getValue()!.slice(0, 10) < today && c.row.original.status === 'AU' ? ' (overdue)' : ''}</span> : '—'),
    }),
    col.accessor('totalQty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    ...(rows.some((r) => r.grandTotal !== undefined) ? [col.accessor('grandTotal', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('qcType', { header: 'QC', cell: (c) => (c.getValue() === 'SUPPLIER' ? 'Supplier' : 'Own') }),
    ...(pending
      ? [
        col.accessor('waitingFor', { header: 'Waiting for', cell: (c) => `${c.getValue() ?? 'An approver'}${c.row.original.approvalStep ? ` (step ${c.row.original.approvalStep})` : ''}` }),
        col.accessor('submittedAt', { header: 'Submitted', cell: (c) => formatDateTime(c.getValue()) }),
      ]
      : [col.accessor('authByName', { header: 'Authorised by', cell: (c) => c.getValue() ?? '—' })]),
    col.accessor('enteredByName', { header: 'Entered by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <PoStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title={pending ? 'PO Pending Authorisation' : 'Purchase Orders'}
        description={pending ? 'Submitted purchase orders waiting for approval, oldest first; above an approver\'s limit a PO moves to the next step' : 'Orders to vendors from approved indents or by hand; authorised POs are what Stores receives against'}
        actions={can(user, 'pur.po.create') && (
          <div className="flex gap-2">
            <Link to="/purchase/orders/from-indents"><Button variant="secondary">Pending indents</Button></Link>
            <Link to="/purchase/orders/new"><Button><Plus className="h-4 w-4" /> New PO</Button></Link>
          </div>
        )} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search number, reference, vendor, order, machine or item" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/purchase/orders/${r.id}`)}
        empty={pending ? 'No purchase order is waiting for approval.' : 'No purchase orders in this branch and year.'} />
    </>
  );
}
