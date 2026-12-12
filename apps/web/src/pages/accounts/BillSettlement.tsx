import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, SettlementPage, SettlementRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Field, Input, PageHeader } from '@/components/ui';
import { TotalsBar } from './payablesUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: [['OPEN', 'Still owed'], ['SETTLED', 'Paid in full']] };
const DOC_PATH: Record<string, string> = { 'acc.vendor_bill': '/accounts/vendor-bills', 'acc.opening_balance': '/accounts/opening-balances' };
const col = createColumnHelper<SettlementRow>();

/** /accounts/bill-settlement: each vendor bill with what payments paid and notes adjusted, and what it still owes. */
export default function BillSettlement() {
  const list = useServerList<SettlementRow>('bill-settlement', '/accounts/bill-settlement', ['partyId', 'from', 'to', 'status']);
  const data = list.query.data as SettlementPage | undefined;
  const columns = [
    col.accessor('docNo', {
      header: 'Bill',
      cell: (c) => {
        const r = c.row.original;
        const to = DOC_PATH[r.docType];
        return to ? <Link className="font-mono text-xs text-primary underline" to={`${to}/${r.docId}`}>{r.docNo ?? '—'}</Link> : <span className="font-mono text-xs">{r.docNo ?? '—'}</span>;
      },
    }),
    col.accessor('billNo', { header: 'Vendor bill no', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}</span> }),
    col.accessor('partyName', { header: 'Vendor' }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('dueDate', { header: 'Due', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('amount', { header: 'Amount', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('paid', { header: 'Paid', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('noted', { header: 'Notes', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('outstanding', { header: 'Outstanding', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status' }),
    col.accessor('settledBy', { header: 'Settled by', cell: (c) => <span className="text-xs">{c.getValue() || '—'}</span> }),
    col.accessor('lastSettledOn', { header: 'Last settled', cell: (c) => (c.getValue() ? formatDate(c.getValue()!) : '—') }),
  ];
  return (
    <>
      <PageHeader title="Bill-wise Settlement" description="Each vendor bill with the payments and notes that settled it, and what it still owes" />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Vendor" htmlFor="partyId" className="min-w-64">
          <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ vendor: 'true' }} searchable allowEmpty emptyLabel="All vendors"
            value={list.filters.partyId ?? ''} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </div>
      <ListTools list={list} filters={[STATUS]} exportPermission="acc.payable.export" savedFilters={false} searchPlaceholder="Search bill, vendor bill no or vendor" />
      {data?.summary && (
        <TotalsBar>
          <span>Amount <strong>{formatINR(data.summary.amount)}</strong></span>
          <span>Paid <strong>{formatINR(data.summary.paid)}</strong></span>
          <span>Notes <strong>{formatINR(data.summary.noted)}</strong></span>
          <span>Outstanding <strong>{formatINR(data.summary.outstanding)}</strong></span>
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No vendor bills for these filters." />
    </>
  );
}
