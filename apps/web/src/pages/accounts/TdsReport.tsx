import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, TdsReportPage, TdsReportRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Field, Input, PageHeader } from '@/components/ui';
import { TotalsBar } from './payablesUi';

const col = createColumnHelper<TdsReportRow>();
const DOC_PATH = { BILL: '/accounts/vendor-bills', PAYMENT: '/accounts/vendor-payments' } as const;

/** /accounts/tds-report: TDS deducted on posted vendor bills and payments (the working year unless dates are given), with totals by section. */
export default function TdsReport() {
  const list = useServerList<TdsReportRow>('tds-report', '/accounts/tds-report', ['from', 'to', 'sectionCode', 'partyId']);
  const data = list.query.data as TdsReportPage | undefined;
  const columns = [
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('docType', { header: 'Document', cell: (c) => (c.getValue() === 'BILL' ? 'Vendor bill' : 'Payment') }),
    col.accessor('docNo', { header: 'Number', cell: (c) => <Link className="font-mono text-xs text-primary underline" to={`${DOC_PATH[c.row.original.docType]}/${c.row.original.docId}`}>{c.getValue() ?? '—'}</Link> }),
    col.accessor('partyName', { header: 'Vendor', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.partyCode}</span></span> }),
    col.accessor('pan', { header: 'PAN', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}</span> }),
    col.accessor('sectionCode', { header: 'Section' }),
    col.accessor('ratePct', { header: 'Rate %', meta: { align: 'right' } }),
    col.accessor('base', { header: 'Base', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('tds', { header: 'TDS', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  ];
  return (
    <>
      <PageHeader title="TDS Report" description="TDS deducted on posted vendor bills and payments, with totals by section" />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
        <Field label="Section code" htmlFor="sectionCode">
          <Input id="sectionCode" className="w-32 font-mono uppercase" placeholder="e.g. 194C" defaultValue={list.filters.sectionCode ?? ''}
            onBlur={(e) => list.setFilter('sectionCode', e.target.value.trim().toUpperCase())} />
        </Field>
        <Field label="Vendor" htmlFor="partyId" className="min-w-64">
          <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ vendor: 'true' }} searchable allowEmpty emptyLabel="All vendors"
            value={list.filters.partyId ?? ''} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
        </Field>
      </div>
      <ListTools list={list} exportPermission="acc.payable.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
      {data?.summary && (
        <TotalsBar>
          <span>Base <strong>{formatINR(data.summary.base)}</strong></span>
          <span>TDS <strong>{formatINR(data.summary.tds)}</strong></span>
          {data.summary.bySection.map((s) => (
            <span key={s.sectionCode} aria-label={`Section ${s.sectionCode}`}>{s.sectionCode}: <strong>{formatINR(s.tds)}</strong> on {formatINR(s.base)} ({s.count})</span>
          ))}
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No TDS deducted for these filters." />
    </>
  );
}
