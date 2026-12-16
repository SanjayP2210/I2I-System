import { useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { CHALLAN_RETURN_STATES, ChallanReturnState } from '@erp/shared';
import { formatDate, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, PageHeader } from '@/components/ui';

export interface ChallanReturnLine {
  id: string; challanId: string; docNo: string; docDate: string; typeLabel: string; partyName: string; item: string; uom: string; qty: number; returned: number; out: number;
  expectedReturnDate: string | null; state: ChallanReturnState; daysLate: number;
}
const TONE = { OVERDUE: 'danger', PENDING: 'warning', RETURNED: 'success' } as const;
const FILTERS: FilterDef[] = [{ key: 'state', label: 'State', options: [['PENDING', 'Still out'], ['OVERDUE', 'Overdue'], ['RETURNED', 'Returned']] }];
const col = createColumnHelper<ChallanReturnLine>();

/** /dispatch/challan-returns: goods sent on returnable and sample challans, what is still out and what is overdue (5e). */
export default function ChallanReturns() {
  const navigate = useNavigate();
  const list = useServerList<ChallanReturnLine>('challan-returns', '/dispatch/challans/returns', ['state', 'partyId']);
  const columns = [
    col.accessor('docNo', { header: 'Challan no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('typeLabel', { header: 'Type' }),
    col.accessor('partyName', { header: 'Party' }),
    col.accessor('item', { header: 'Item' }),
    col.accessor('qty', { header: 'Sent', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom}`, meta: { align: 'right' } }),
    col.accessor('returned', { header: 'Returned', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('out', { header: 'Still out', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('expectedReturnDate', { header: 'Expected back', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    col.accessor('state', { header: 'State', cell: (c) => <Badge tone={TONE[c.getValue()]}>{CHALLAN_RETURN_STATES[c.getValue()]}{c.row.original.daysLate ? ` ${c.row.original.daysLate} days` : ''}</Badge> }),
  ];
  return (
    <>
      <PageHeader title="Challan Returns" description="Goods out on returnable and sample challans of this branch, any year; open a challan to receive them back" />
      <ListTools list={list} filters={FILTERS} exportPermission="dis.challan.export" savedFilters={false} searchPlaceholder="Search challan, party, item or serial number" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/dispatch/challans/${r.challanId}`)}
        empty="No returnable or sample challans issued by this branch." />
    </>
  );
}
