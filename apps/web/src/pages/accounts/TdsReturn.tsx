import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { formatDate, formatINR } from '@/lib/format';
import { TDS_QUARTERS, TdsQuarter } from '@erp/shared';
import { api, download, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import type { Tds26qCheck, TdsReturnPage, TdsReturnRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';
import { GridCard, Td, TotalsBar } from './payablesUi';

const col = createColumnHelper<TdsReturnRow>();
/** The Form 26Q file of a quarter: what stops it, then the download (the RPU text file for the FVU). */
function File26q() {
  const { user } = useAuth();
  const [quarter, setQuarter] = useState<TdsQuarter>('Q1');
  const check = useQuery({ queryKey: ['tds-26q', quarter], queryFn: () => api<Tds26qCheck>(`/accounts/tds-return/26q/check${qs({ quarter })}`) });
  const get = useMutation({ mutationFn: () => download(`/accounts/tds-return/26q${qs({ quarter })}`, check.data?.fileName ?? '26Q.txt') });
  const c = check.data;
  return (
    <Card className="mb-4 space-y-2">
      <h2 className="text-sm font-semibold">Form 26Q file</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Quarter of the working year" htmlFor="quarter26q">
          <Select id="quarter26q" className="w-auto" value={quarter} onChange={(e) => setQuarter(e.target.value as TdsQuarter)}>
            {(Object.keys(TDS_QUARTERS) as TdsQuarter[]).map((q) => <option key={q} value={q}>{q}: {TDS_QUARTERS[q]}</option>)}
          </Select>
        </Field>
        {can(user, 'acc.tds_return.export') && <Button size="sm" disabled={!c?.ready || get.isPending} onClick={() => get.mutate()}>{get.isPending ? 'Making…' : 'Download 26Q file'}</Button>}
      </div>
      {check.error && <Alert>{errorText(check.error)}</Alert>}
      {get.error && <Alert>{errorText(get.error)}</Alert>}
      {c && c.ready && <p className="text-sm">{c.counts.challans} challan(s), {c.counts.deductees} deductee record(s), TDS {formatINR(c.totals.deducted)}. Check the file with the FVU before filing.</p>}
      {c && !c.ready && <ul className="list-disc pl-5 text-sm text-danger">{c.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {c && !!c.warnings.length && <ul className="list-disc pl-5 text-sm text-muted-foreground">{c.warnings.map((p) => <li key={p}>{p}</li>)}</ul>}
    </Card>
  );
}

const DOC_PATH = { BILL: '/accounts/vendor-bills', PAYMENT: '/accounts/vendor-payments' } as const;

/**
 * /accounts/tds-return (4c-1): the TDS return of the branch for a period (a quarter, usually; the working year when no
 * dates are given): each deduction with the challan of its section that paid it, and per section what was deducted,
 * deposited and is still to deposit. Export: one workbook with the deductions, the challans and the summary.
 */
export default function TdsReturn() {
  const list = useServerList<TdsReturnRow>('tds-return', '/accounts/tds-return', ['from', 'to', 'sectionCode']);
  const data = list.query.data as TdsReturnPage | undefined;
  const columns = [
    col.accessor('sectionCode', { header: 'Section' }),
    col.accessor('partyName', { header: 'Deductee', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.partyCode}</span></span> }),
    col.accessor('pan', { header: 'PAN', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '—'}</span> }),
    col.accessor('docNo', { header: 'Document', cell: (c) => <Link className="font-mono text-xs text-primary underline" to={`${DOC_PATH[c.row.original.docType]}/${c.row.original.docId}`}>{c.getValue() ?? '—'}</Link> }),
    col.accessor('docDate', { header: 'Deducted on', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('base', { header: 'Paid or credited', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('ratePct', { header: 'Rate %', meta: { align: 'right' } }),
    col.accessor('tds', { header: 'TDS', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('challanNo', { header: 'Challan', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()} · {formatDate(c.row.original.challanDate)} · BSR {c.row.original.bsrCode}</span> : <span className="text-danger">Not deposited</span>) }),
  ];
  const s = data?.summary;
  return (
    <>
      <PageHeader title="TDS Return" description="Section-wise TDS deducted on posted bills and payments with the challans that paid it; export for the quarterly return" />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
        <Field label="Section code" htmlFor="sectionCode">
          <Input id="sectionCode" className="w-32 font-mono uppercase" placeholder="e.g. 194C" defaultValue={list.filters.sectionCode ?? ''}
            onBlur={(e) => list.setFilter('sectionCode', e.target.value.trim().toUpperCase())} />
        </Field>
      </div>
      <File26q />
      <ListTools list={list} exportPermission="acc.tds_return.export" savedFilters={false} searchPlaceholder="Search is by the filters above" />
      {s && (
        <TotalsBar>
          <span>Deducted <strong>{formatINR(s.totals.deducted)}</strong></span>
          <span>Deposited <strong>{formatINR(s.totals.deposited)}</strong></span>
          <span>To deposit <strong>{formatINR(s.totals.difference)}</strong></span>
        </TotalsBar>
      )}
      {!!s?.sections.length && (
        <div className="mb-4">
          <GridCard title="By section" head={['Section', 'Deductions', 'Paid or credited', 'TDS deducted', 'Challans', 'TDS deposited', 'To deposit']}>
            {s.sections.map((x) => (
              <tr key={x.sectionCode} className="border-t border-border" aria-label={`Section ${x.sectionCode}`}>
                <Td mono>{x.sectionCode}</Td><Td right>{x.deductions}</Td><Td right>{formatINR(x.base)}</Td><Td right>{formatINR(x.deducted)}</Td>
                <Td right>{x.challans}</Td><Td right>{formatINR(x.deposited)}</Td><Td right>{formatINR(x.difference)}</Td>
              </tr>
            ))}
          </GridCard>
        </div>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No TDS deducted for these filters." />
    </>
  );
}
