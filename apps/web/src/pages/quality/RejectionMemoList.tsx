import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { REJECTION_MEMO_STATUS_LABEL, REJECTION_MEMO_STATUSES } from '@erp/shared';
import { formatDate, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { RejectionMemoRow } from './qcForm';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: REJECTION_MEMO_STATUSES.map((s) => [s, REJECTION_MEMO_STATUS_LABEL[s]] as const) };
const PENDING: FilterDef = { key: 'pendingReturn', label: 'Return', options: [['true', 'Goods still to go back (any year)']] };
const col = createColumnHelper<RejectionMemoRow>();

/** /quality/rejection-memos: one memo per rejected GAM line, on record until the goods go back to the vendor. */
export default function RejectionMemoList() {
  const navigate = useNavigate();
  const list = useServerList<RejectionMemoRow>('rejection-memos', '/quality/rejection-memos', ['status', 'pendingReturn']);
  const columns = [
    col.accessor('docNo', { header: 'Memo no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.vendor.name, { id: 'vendor', header: 'Vendor' }),
    col.accessor((r) => r.item.code, { id: 'item', header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.item.name}</span> }),
    col.accessor((r) => r.rejectionReason.name, { id: 'reason', header: 'Reason' }),
    col.accessor('qty', { header: 'Rejected', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('returnedQty', { header: 'Returned', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('pendingReturn', { header: 'To return', cell: (c) => (c.getValue() ? <strong>{formatNumber(c.getValue())}</strong> : '—'), meta: { align: 'right' } }),
    col.accessor('reopenedQty', { header: 'Reopened on PO', cell: (c) => (Number(c.getValue()) ? formatNumber(c.getValue()) : '—'), meta: { align: 'right' } }),
    col.accessor((r) => r.qcInward.docNo, { id: 'gam', header: 'GAM', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={REJECTION_MEMO_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Rejection Memos" description="Rejected goods stay on record until they go back to the vendor on a return gate pass" />
      <ListTools list={list} filters={[STATUS, PENDING]} savedFilters={false} searchPlaceholder="Search memo, vendor, GAM or item" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/quality/rejection-memos/${r.id}`)}
        empty="No rejection memos." />
    </>
  );
}
