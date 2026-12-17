import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACC_DOC_STATUS_LABEL, warnings, YEAR_CLOSE_STATUSES } from '@erp/shared';
import { fyLabel } from '@/lib/workContext';
import { api, download, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import type { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';
import { Info } from '../production/productionUi';
import { GridCard, Td } from './payablesUi';
import { CheckRow, PROOF_LABEL, ProofRow, ProofSection, YearCloseDetail } from './yearEndUi';

const PATH = '/accounts/year-end';
const TONE = { SOFT: 'warning', HARD: 'success', REJECTED: 'danger', REOPENED: 'neutral' } as const;
type Act = 'hard-close' | 'reject' | 'reopen';
const ACT_LABEL: Record<Act, string> = { 'hard-close': 'Hard close and lock the year', reject: 'Send back', reopen: 'Re-open the year' };

/**
 * /accounts/year-end/:id (6a): one close. Hard close (Admin, another user, a reason), send back or re-open; the closing
 * journals per branch; and the proof that the next year's opening equals this year's closing, line by line.
 */
export default function YearClosePage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['year-end', id], queryFn: () => api<YearCloseDetail>(`${PATH}/${id}`) });
  const [asking, setAsking] = useState<Act | null>(null);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const act = useMutation({
    mutationFn: (a: Act) => api<YearCloseDetail>(`${PATH}/${id}/${a}`, { method: 'POST', json: { rowVersion: doc.data!.rowVersion, reason: reason.trim(), ...(a === 'hard-close' ? { acknowledgeWarnings: confirmed } : {}) } }),
    onSuccess: async (r) => { setAsking(null); setReason(''); qc.setQueryData(['year-end', id], r); await qc.invalidateQueries({ queryKey: ['year-end'] }); },
  });
  if (doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const d = doc.data!;
  const warn = warnings(d.checks ?? []);
  const acts: Act[] = [
    ...(d.status === 'SOFT' && can(user, 'acc.year_close.approve') ? (['hard-close', 'reject'] as const) : []),
    ...((d.status === 'SOFT' || d.status === 'HARD') && can(user, 'acc.year_close.cancel') ? (['reopen'] as const) : []),
  ];
  return (
    <>
      <PageHeader title={`Year-end close ${fyLabel(d.fyCode)}`} description={`Carries into ${fyLabel(d.nextFyCode)}. Last day ${formatDate(d.yearEnd)}`} actions={<Badge tone={TONE[d.status]}>{YEAR_CLOSE_STATUSES[d.status]}</Badge>} />
      <div className="max-w-6xl space-y-4">
        {!!acts.length && (
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {acts.map((a) => <Button key={a} size="sm" variant={a === 'hard-close' ? 'primary' : 'secondary'} disabled={act.isPending} onClick={() => { act.reset(); setAsking(a); }}>{ACT_LABEL[a]}</Button>)}
              {d.status === 'SOFT' && <span className="text-xs text-muted-foreground">An Admin who did not soft close the year hard closes it.</span>}
            </div>
            {asking && (
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
                {asking === 'hard-close' && !!warn.length && <label className="flex items-center gap-2 text-sm"><Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I have read the {warn.length} warning(s) below and want to go on</label>}
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Reason" htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                  <Button type="submit" size="sm" disabled={act.isPending || !reason.trim() || (asking === 'hard-close' && !!warn.length && !confirmed)}>{act.isPending ? 'Working…' : ACT_LABEL[asking]}</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
                </div>
              </form>
            )}
            <SaveError error={act.error} />
          </Card>
        )}
        <Card className="grid gap-3 text-sm sm:grid-cols-4">
          <Info label="Soft closed by">{d.enteredByName ?? '—'}</Info><Info label="On">{formatDateTime(d.submittedAt)}</Info>
          <Info label="Hard closed by">{d.authByName ?? '—'}</Info><Info label="On">{d.authAt ? formatDateTime(d.authAt) : '—'}</Info>
          {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
          {d.reason && <Info label="Reason of the hard close">{d.reason}</Info>}
          {d.reopenReason && <Info label={d.status === 'REJECTED' ? 'Sent back because' : 'Re-opened because'}>{d.reopenReason} ({d.reopenedByName ?? ''}, {formatDateTime(d.reopenedAt)})</Info>}
        </Card>
        {!!d.closingStock?.length && <ClosingStock id={id} d={d} />}
        {!!d.branches.length && (
          <GridCard title="Closing journals: profit or loss moved to reserves" head={['Branch', 'Income', 'Expenses', 'Profit or loss', 'Journal', ...(d.branches[0].stockValue === undefined ? [] : ['Closing stock value'])]}>
            {d.branches.map((b) => (
              <tr key={b.id} className="border-t border-border">
                <Td>{b.branchCode} · {b.branchName}</Td><Td right>{formatINR(b.income)}</Td><Td right>{formatINR(b.expense)}</Td>
                <Td right>{formatINR(Math.abs(Number(b.result)))} {Number(b.result) < 0 ? 'loss' : 'profit'}</Td><Td>{b.voucherNo ?? 'Nothing to move'}</Td>
                {b.stockValue !== undefined && <Td right>{formatINR(b.stockValue)}</Td>}
              </tr>
            ))}
          </GridCard>
        )}
        {d.proof && <Proof id={id} d={d} />}
        {!!d.checks?.length && <Card><h2 className="text-sm font-semibold">Pre-close checks at the last step</h2><ul className="divide-y divide-border">{d.checks.map((c) => <CheckRow key={c.code} check={c} />)}</ul></Card>}
        <Link to={PATH}><Button variant="ghost">Back to the years</Button></Link>
      </div>
    </>
  );
}

/** The closing-stock journals: one per branch with stock, checked and approved on the Journals page before the hard close. */
function ClosingStock({ id, d }: { id: string; d: YearCloseDetail }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const propose = useMutation({ mutationFn: () => api<YearCloseDetail>(`${PATH}/${id}/closing-stock`, { method: 'POST', json: {} }), onSuccess: (r) => qc.setQueryData(['year-end', id], r) });
  const rows = d.closingStock!;
  const todo = rows.some((r) => r.problem);
  return (
    <section aria-label="Closing stock" className="space-y-2">
      <GridCard title="Closing stock: one journal per branch, at the Stock Valuation" head={['Branch', 'Stock value', 'In the books', 'Journal', 'Reversed in the next year by', 'To do']}>
        {rows.map((r) => (
          <tr key={r.branchId} className="border-t border-border">
            <Td>{r.branchCode}</Td><Td right>{amount(r.value)}</Td><Td right>{amount(r.booked)}</Td>
            <Td>{r.journal ? <Link className="text-primary underline" to={`/accounts/journals/${r.journal.id}`}>{r.journal.docNo ?? ACC_DOC_STATUS_LABEL[r.journal.status]}</Link> : '—'}</Td><Td>{r.reversalNo ?? '—'}</Td>
            <Td>{r.problem ? <Badge tone="warning">{r.problem}</Badge> : <Badge tone="success">Done</Badge>}</Td>
          </tr>
        ))}
      </GridCard>
      {d.status === 'SOFT' && (
        <div className="flex flex-wrap items-center gap-3">
          {can(user, 'acc.year_close.create') && <Button size="sm" variant="secondary" disabled={propose.isPending} onClick={() => propose.mutate()}>{propose.isPending ? 'Working…' : 'Propose again from the stock'}</Button>}
          {todo && <span className="text-xs text-muted-foreground">To open a journal, work in its branch and in {fyLabel(d.fyCode)}. The year is hard closed only when every branch is done.</span>}
        </div>
      )}
      <SaveError error={propose.error} />
    </section>
  );
}

const amount = (v: number | undefined) => (v === undefined ? '—' : formatINR(v));

/** The proof: totals per section, then the lines of the chosen one, paged; differences can be shown alone. */
function Proof({ id, d }: { id: string; d: YearCloseDetail }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const section = (params.get('section') ?? 'ledgers') as ProofSection;
  const page = Number(params.get('page') ?? 1) || 1;
  const only = params.get('differencesOnly') === 'true';
  const set = (p: Record<string, string>) => setParams({ section, ...(only ? { differencesOnly: 'true' } : {}), ...p }, { replace: true });
  const list = useQuery({ queryKey: ['year-end', id, 'proof', section, page, only], queryFn: () => api<Page<ProofRow>>(`${PATH}/${id}/proof${qs({ section, page, pageSize: 50, differencesOnly: only ? 'true' : undefined })}`) });
  const exporting = useMutation({ mutationFn: () => download(`${PATH}/${id}/proof/export`, 'year-end-proof.xlsx') });
  const qty = section === 'stock' || section === 'layers';
  const what = section === 'ledgers' ? ['Ledger', 'Group'] : section === 'items' ? ['Party', 'Bill'] : section === 'stock' ? ['Item', 'Godown and type'] : ['Item', 'Layer'];
  const describe = (r: ProofRow): [string, string] => section === 'ledgers' ? [`${r.code} · ${r.name}`, r.group ?? '']
    : section === 'items' ? [`${r.partyCode} · ${r.partyName}`, `${r.kind} ${r.docNo ?? ''}, ${formatDate(r.docDate)}, ${r.ageDays} days old`]
      : section === 'stock' ? [`${r.itemCode} · ${r.itemName}`, `${r.godownCode}${r.locationCode ? ` / ${r.locationCode}` : ''}, ${r.stockType}`] : [`${r.itemCode} · ${r.itemName}`, String(r.layer)];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 50));
  return (
    <section aria-label="Carry-forward proof" className="space-y-3">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold">Opening of {fyLabel(d.nextFyCode)} equals closing of {fyLabel(d.fyCode)}</h2>
          <Badge tone={d.proof!.pass ? 'success' : 'danger'}>{d.proof!.pass ? 'Everything agrees' : 'There are differences'}</Badge>
          {can(user, 'acc.year_close.export') && <Button size="sm" variant="secondary" disabled={exporting.isPending} onClick={() => exporting.mutate()}>Export</Button>}
        </div>
        <div className="flex flex-wrap gap-2">
          {d.proof!.sections.map((s) => (
            <Button key={s.section} size="sm" variant={s.section === section ? 'primary' : 'secondary'} aria-pressed={s.section === section} onClick={() => set({ section: s.section })}>
              {PROOF_LABEL[s.section]}: {s.match ? `${formatNumber(s.rows)} agree` : `${formatNumber(s.differences)} differ`}
            </Button>
          ))}
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={only} onChange={(e) => setParams({ section, ...(e.target.checked ? { differencesOnly: 'true' } : {}) }, { replace: true })} /> Differences only</label>
        </div>
        <SaveError error={exporting.error ?? list.error} />
      </Card>
      <GridCard head={['Branch', ...what, ...(qty ? ['Closing qty', 'Opening qty'] : []), 'Closing', 'Opening', 'Agrees']}>
        {(list.data?.items ?? []).map((r) => {
          const [a, b] = describe(r);
          return (
            <tr key={r.key} className="border-t border-border">
              <Td>{r.branchCode}</Td><Td>{a}</Td><Td>{b}</Td>
              {qty && <><Td right>{formatNumber(r.closingQty)}</Td><Td right>{formatNumber(r.openingQty)}</Td></>}
              <Td right>{amount(r.closing)}</Td><Td right>{amount(r.opening)}</Td><Td><Badge tone={r.match ? 'success' : 'danger'}>{r.match ? 'Yes' : 'No'}</Badge></Td>
            </tr>
          );
        })}
        {list.data && !list.data.items.length && <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">{only ? 'No differences.' : 'Nothing to carry forward here.'}</td></tr>}
      </GridCard>
      {pages > 1 && <div className="flex items-center gap-2 text-sm"><Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>Previous</Button>Page {page} of {pages}<Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>Next</Button></div>}
    </section>
  );
}
