import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate } from '@/lib/format';
import { SerialRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, PageHeader } from '@/components/ui';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: [['LIVE', 'Dispatched'], ['RELEASED', 'Released (document cancelled)']] };
const col = createColumnHelper<SerialRow>();
const doc = (d: { id: string; docNo: string | null } | null, base: string) => (d ? <Link className="font-mono text-xs underline" to={`${base}/${d.id}`} onClick={(e) => e.stopPropagation()}>{d.docNo ?? 'Draft'}</Link> : '—');
const columns = [
  col.accessor('serialNo', { header: 'Serial no', cell: (c) => <span className="font-mono text-xs font-medium">{c.getValue()}</span> }),
  col.accessor((r) => `${r.item.code}: ${r.item.name}`, { id: 'item', header: 'Item' }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
  col.accessor((r) => r.challan, { id: 'challan', header: 'Challan', cell: (c) => doc(c.getValue(), '/dispatch/challans') }),
  col.accessor((r) => r.invoice, { id: 'invoice', header: 'Invoice', cell: (c) => doc(c.getValue(), '/dispatch/invoices') }),
  col.accessor((r) => r.invoice?.docDate ?? r.challan?.docDate ?? r.createdAt, { id: 'date', header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor('status', { header: 'Status', cell: (c) => <Badge tone={c.getValue() === 'LIVE' ? 'success' : 'neutral'}>{c.getValue() === 'LIVE' ? 'Dispatched' : 'Released'}</Badge> }),
];

/** /dispatch/serials: Dispatch Serial Numbers (08 Dispatch Sr. No.), the register of serials sent out on challans and invoices. */
export default function SerialRegister() {
  const list = useServerList<SerialRow>('serials', '/dispatch/serials', ['status']);
  return (
    <>
      <PageHeader title="Dispatch Serial Numbers" description="Every serial number sent out on a challan or an invoice in this branch and year. A serial of an item is dispatched once; cancelling the document releases it." />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search serial no, item, party, challan or invoice no" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No serial numbers dispatched in this branch and year." />
    </>
  );
}
