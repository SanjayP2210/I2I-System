import { useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import type { ReceivableBill, ReceivableRow, ReceivablesPage } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { Button, Card, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';

const col = createColumnHelper<ReceivableRow>();

/**
 * /accounts/receivables: what each customer owes on open bills in the branch, aged as on a date into buckets of days
 * past due (30, 60, 90 unless changed), with advances held and the net. A party row opens its bills.
 */
export default function Receivables() {
  const list = useServerList<ReceivableRow>('receivables', '/accounts/receivables', ['asOf', 'partyId', 'buckets', 'overdueOnly']);
  const data = list.query.data as ReceivablesPage | undefined;
  const buckets = data?.summary.buckets ?? [];
  const [party, setParty] = useState<ReceivableRow | null>(null);
  const columns = [
    col.accessor('partyName', { header: 'Party', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.partyCode}</span></span> }),
    col.accessor('bills', { header: 'Bills', meta: { align: 'right' } }),
    col.accessor('oldestDue', { header: 'Oldest due', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    ...buckets.map((b) => col.accessor((r) => r.buckets[b.key] ?? 0, { id: `b-${b.key}`, header: b.label, cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } })),
    col.accessor('outstanding', { header: 'Outstanding', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('advance', { header: 'Advance', cell: (c) => (c.getValue() ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('net', { header: 'Net', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title="Receivables" description="Open bills by customer, aged by days past due, with advances held" />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="As on" htmlFor="asOf"><Input id="asOf" type="date" className="w-auto" value={list.filters.asOf ?? ''} onChange={(e) => list.setFilter('asOf', e.target.value)} /></Field>
        <Field label="Buckets (days past due)" htmlFor="buckets" hint="Rising, comma separated, e.g. 30,60,90">
          <Input id="buckets" className="w-40" placeholder="30,60,90" defaultValue={list.filters.buckets ?? ''} onBlur={(e) => list.setFilter('buckets', e.target.value.replace(/\s+/g, ''))} />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Checkbox checked={list.filters.overdueOnly === 'true'} onChange={(e) => list.setFilter('overdueOnly', e.target.checked ? 'true' : '')} /> Overdue only
        </label>
      </div>
      <ListTools list={list} exportPermission="acc.open_item.export" savedFilters={false} searchPlaceholder="Search party name or code" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>As on <strong>{formatDate(data.summary.asOf)}</strong></span>
          {buckets.map((b) => <span key={b.key}>{b.label} <strong>{formatINR(data.summary.totals[b.key] ?? 0)}</strong></span>)}
          <span>Outstanding <strong>{formatINR(data.summary.outstanding)}</strong></span>
          <span>Overdue <strong>{formatINR(data.summary.overdue)}</strong></span>
          <span>Advance <strong>{formatINR(data.summary.advance)}</strong></span>
          <span>Net <strong>{formatINR(data.summary.net)}</strong></span>
        </Card></div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => setParty(party?.partyId === r.partyId ? null : r)}
        empty="No customer owes anything on open bills for these filters." />
      {party && <PartyBills party={party} asOf={list.filters.asOf} buckets={list.filters.buckets} onClose={() => setParty(null)} />}
    </>
  );
}

/** One party's open bills with what each owes, days past due and bucket. */
function PartyBills({ party, asOf, buckets, onClose }: { party: ReceivableRow; asOf?: string; buckets?: string; onClose: () => void }) {
  const bills = useQuery({
    queryKey: ['receivables', 'items', party.partyId, asOf, buckets],
    queryFn: () => api<{ items: ReceivableBill[] }>(`/accounts/receivables/items${qs({ partyId: party.partyId, asOf, buckets })}`),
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
