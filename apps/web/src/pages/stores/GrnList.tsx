import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { GRN_STATUS_LABEL, GRN_STATUSES, GRN_VOUCHER_CODES, GRN_VOUCHERS } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { DocStatusBadge } from './storesUi';
import { GrnRow } from './grnForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: GRN_STATUSES.map((s) => [s, GRN_STATUS_LABEL[s]] as const) };
const VOUCHER: FilterDef = { key: 'voucher', label: 'Voucher type', options: GRN_VOUCHER_CODES.map((v) => [v, GRN_VOUCHERS[v]] as const) };
const col = createColumnHelper<GrnRow>();

/** /stores/grn: goods receipt notes of the branch and year (12 Stores "Goods Receipt Note" list). */
export default function GrnList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<GrnRow>('grn', '/stores/grn', ['status', 'voucher']);
  const rows = list.query.data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'GRN no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.voucherType.name, { id: 'voucher', header: 'Voucher type' }),
    col.accessor((r) => r.vendor.name, { id: 'vendor', header: 'Vendor' }),
    col.accessor('refNo', { header: 'Ref no', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('refDate', { header: 'Ref date', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    col.accessor((r) => r.po?.docNo ?? '', { id: 'po', header: 'PO', cell: (c) => c.getValue() || '—' }),
    col.accessor('totalQty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('qcPending', { header: 'Waiting for QC', cell: (c) => (c.getValue() ? formatNumber(c.getValue()) : '—'), meta: { align: 'right' } }),
    ...(rows.some((r) => r.totalAmount !== undefined) ? [col.accessor('totalAmount', { header: 'Amount', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })] : []),
    col.accessor('authByName', { header: 'Auth by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('enteredByName', { header: 'Entry by', cell: (c) => c.getValue() ?? '—' }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={GRN_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Goods Receipt Note" description="Goods received by Stores; they stay on QC hold until QC accepts them"
        actions={can(user, 'sto.grn.create') && <Link to="/stores/grn/new"><Button><Plus className="h-4 w-4" /> New</Button></Link>} />
      <ListTools list={list} filters={[STATUS, VOUCHER]} savedFilters={false} searchPlaceholder="Search GRN, vendor, ref, challan, PO or item" />
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/stores/grn/${r.id}`)}
        empty="No GRNs in this branch and year." />
    </>
  );
}
