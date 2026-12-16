import { createColumnHelper } from '@tanstack/react-table';
import { WARRANTY_STATUSES, WarrantyStatus } from '@erp/shared';
import { formatDate } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, Card, Field, Input, PageHeader } from '@/components/ui';

interface WarrantyRow {
  id: string; serialNo: string; item: { code: string; name: string }; party: { name: string }; invoice: { docNo: string; docDate: string } | null;
  warrantyStart: string | null; warrantyEnd: string | null; warranty: WarrantyStatus;
}
const FILTERS: FilterDef[] = [{ key: 'warranty', label: 'Warranty', options: Object.entries(WARRANTY_STATUSES) }];
const col = createColumnHelper<WarrantyRow>();
const TONE: Record<WarrantyStatus, 'success' | 'danger' | 'neutral'> = { IN_WARRANTY: 'success', OUT_OF_WARRANTY: 'danger', UNKNOWN: 'neutral' };

export const WarrantyBadge = ({ status }: { status: WarrantyStatus }) => <Badge tone={TONE[status]}>{WARRANTY_STATUSES[status]}</Badge>;

/**
 * /service/warranty: machines dispatched from this branch on issued invoices, any year, with their warranty (from the
 * invoice date for the item's months or the company default) judged on a chosen date. Filters, search, export.
 */
export default function WarrantyRegister() {
  const list = useServerList<WarrantyRow>('warranty-register', '/service/warranty', ['warranty', 'on', 'endFrom', 'endTo', 'partyId', 'itemId']);
  const f = list.filters as Record<string, string | undefined>;
  const columns = [
    col.accessor('serialNo', { header: 'Serial no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor((r) => `${r.item.code} · ${r.item.name}`, { id: 'item', header: 'Item' }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Customer' }),
    col.accessor((r) => r.invoice?.docNo ?? '—', { id: 'invoice', header: 'Invoice', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('warrantyStart', { header: 'From', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('warrantyEnd', { header: 'To', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    col.accessor('warranty', { header: 'Warranty', cell: (c) => <WarrantyBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Warranty Register" description="Machines sold from this branch with their serial numbers and warranty" />
      <Card className="mb-3 grid max-w-2xl grid-cols-3 gap-2">
        <Field label="Warranty on" htmlFor="on" hint="Blank: today"><Input id="on" type="date" value={f.on ?? ''} onChange={(e) => list.setFilter('on', e.target.value)} /></Field>
        <Field label="Ending from" htmlFor="endFrom"><Input id="endFrom" type="date" value={f.endFrom ?? ''} onChange={(e) => list.setFilter('endFrom', e.target.value)} /></Field>
        <Field label="Ending to" htmlFor="endTo"><Input id="endTo" type="date" value={f.endTo ?? ''} onChange={(e) => list.setFilter('endTo', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={FILTERS} exportPermission="ser.warranty.export" savedFilters={false} searchPlaceholder="Search serial, item, customer or invoice" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No machines sold from this branch on issued invoices." />
    </>
  );
}
