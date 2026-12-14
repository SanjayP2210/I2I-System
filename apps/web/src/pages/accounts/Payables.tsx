import { useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, ReceivableBill, ReceivableRow, ReceivablesPage } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Button, Card, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';
import { TotalsBar } from './payablesUi';

const col = createColumnHelper<ReceivableRow>();

/**
 * /accounts/vendor-outstanding and /accounts/payables-ageing: what the branch owes each vendor on open bills as on a
 * date, with advances paid (unallocated payments, unadjusted debit notes) and the net. The ageing view splits the
 * outstanding into buckets of days past due (30, 60, 90 unless changed). A vendor row opens its bills. Copied from
 * Receivables.
 */
export default function Payables({ ageing = false }: { ageing?: boolean }) {
  const path = ageing ? '/accounts/payables-ageing' : '/accounts/vendor-outstanding';
  const list = useServerList<ReceivableRow>(ageing ? 'payables-ageing' : 'vendor-outstanding', path, ['asOf', 'partyId', 'buckets', 'overdueOnly']);
  const data = list.query.data as ReceivablesPage | undefined;
  const buckets = ageing ? data?.summary.buckets ?? [] : [];
  const [party, setParty] = useState<ReceivableRow | null>(null);
  const columns = [
    col.accessor('partyName', { header: 'Vendor', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.partyCode}</span></span> }),
    col.accessor('bills', { header: 'Bills', meta: { align: 'right' } }),
    col.accessor('oldestDue', { header: 'Oldest due', cell: (c) => (c.getValue() ? formatDate(c.getValue()!) : '—') }),
    ...buckets.map((b) => col.accessor((r) => r.buckets[b.key] ?? 0, { id: `b-${b.key}`, header: b.label, cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } })),
    col.accessor('outstanding', { header: 'Outstanding', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    ...(ageing ? [] : [col.accessor('overdue', { header: 'Overdue', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } })]),
    col.accessor('advance', { header: 'Advance', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('net', { header: 'Net payable', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title={ageing ? 'Payables Ageing' : 'Vendor Outstanding'}
        description={ageing ? 'Open vendor bills aged by days past due, by vendor' : 'What the branch owes each vendor on open bills, with advances paid and the net'} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="As on" htmlFor="asOf"><Input id="asOf" type="date" className="w-auto" value={list.filters.asOf ?? ''} onChange={(e) => list.setFilter('asOf', e.target.value)} /></Field>
        <Field label="Vendor" htmlFor="partyId" className="min-w-64">
          <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ vendor: 'true' }} searchable allowEmpty emptyLabel="All vendors"
            value={list.filters.partyId ?? ''} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
        </Field>
        {ageing && (
          <Field label="Buckets (days past due)" htmlFor="buckets" hint="Rising, comma separated, e.g. 30,60,90">
            <Input id="buckets" className="w-40" placeholder="30,60,90" defaultValue={list.filters.buckets ?? ''} onBlur={(e) => list.setFilter('buckets', e.target.value.replace(/\s+/g, ''))} />
          </Field>
        )}
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Checkbox checked={list.filters.overdueOnly === 'true'} onChange={(e) => list.setFilter('overdueOnly', e.target.checked ? 'true' : '')} /> Overdue only
        </label>
      </div>
      <ListTools list={list} exportPermission="acc.payable.export" savedFilters={false} searchPlaceholder="Search vendor name or code" />
      {data && (
        <TotalsBar>
          <span>As on <strong>{formatDate(data.summary.asOf)}</strong></span>
          {buckets.map((b) => <span key={b.key}>{b.label} <strong>{formatINR(data.summary.totals[b.key] ?? 0)}</strong></span>)}
          <span>Outstanding <strong>{formatINR(data.summary.outstanding)}</strong></span>
          <span>Overdue <strong>{formatINR(data.summary.overdue)}</strong></span>
          <span>Advance <strong>{formatINR(data.summary.advance)}</strong></span>
          <span>Net payable <strong>{formatINR(data.summary.net)}</strong></span>
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => setParty(party?.partyId === r.partyId ? null : r)}
        empty="Nothing owed to vendors on open bills for these filters." />
      {party && <VendorBills party={party} asOf={list.filters.asOf} buckets={list.filters.buckets} onClose={() => setParty(null)} />}
    </>
  );
}

/** One vendor's open bills with what each still owes, days past due and bucket (the ageing drill-down). */
function VendorBills({ party, asOf, buckets, onClose }: { party: ReceivableRow; asOf?: string; buckets?: string; onClose: () => void }) {
  const bills = useQuery({
    queryKey: ['payables-ageing', 'items', party.partyId, asOf, buckets],
    queryFn: () => api<{ items: ReceivableBill[] }>(`/accounts/payables-ageing/items${qs({ partyId: party.partyId, asOf, buckets })}`),
  });
  return (
    <section aria-label={`Bills of ${party.partyName}`} className="mt-4">
      <Card className="overflow-x-auto p-0">
        <div className="flex items-center gap-3 px-3 pt-3">
          <h2 className="text-sm font-semibold">Open bills of {party.partyName}</h2>
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </div>
        {bills.isLoading ? <Loading /> : (
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Bill</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Due</th><th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right">Settled</th><th className="px-3 py-2 text-right">Outstanding</th><th className="px-3 py-2 text-right">Days past due</th><th className="px-3 py-2">Bucket</th>
              </tr>
            </thead>
            <tbody>
              {(bills.data?.items ?? []).map((b) => (
                <tr key={b.id} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-xs">{b.docNo ?? '—'}</td>
                  <td className="px-3 py-2">{formatDate(b.docDate)}</td>
                  <td className="px-3 py-2">{formatDate(b.dueDate)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(b.amount)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(b.settledAmount)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(b.outstanding)}</td>
                  <td className="px-3 py-2 text-right">{b.daysPastDue}</td>
                  <td className="px-3 py-2">{b.bucketLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </section>
  );
}
