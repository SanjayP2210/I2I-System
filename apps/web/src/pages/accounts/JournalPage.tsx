import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accDocActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, Journal } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { emptyJournalForm, emptyJournalLine, formFromJournal, journalBody, JournalForm, journalProblem, journalTotals } from './accountsForm';
import { AccActions, AccStatusBadge, PostingsTable } from './accountsUi';

const PATH = '/accounts/journals';

/**
 * /accounts/journals/new and /accounts/journals/:id: the form while a draft or rejected (one debit and one credit line
 * to start, live totals and difference; refused until debits equal credits), otherwise the record with its actions.
 */
export default function JournalPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['journal', id], queryFn: () => api<Journal>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.journal.create') : !!d && !d.purpose && can(user, 'acc.journal.edit') && !accDocActionRefusal('Journal', d.status, 'edit');
  const [form, setForm] = useState<JournalForm>(emptyJournalForm());
  useEffect(() => { if (d) setForm(formFromJournal(d)); }, [d]);
  const setLine = (i: number, patch: Partial<JournalForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const done = async (r: Journal) => {
    qc.setQueryData(['journal', r.id], r);
    await qc.invalidateQueries({ queryKey: ['journal'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = journalProblem(form);
  const totals = journalTotals(form);
  const save = useMutation({ mutationFn: () => api<Journal>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: journalBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New journal' : d!.docNo ? `Journal ${d!.docNo}` : 'Journal (not posted yet)'}
        description={d ? d.adjustReason : 'An adjustment between ledgers: debits must equal credits'} actions={d && <><AccStatusBadge status={d.status} /><PrintButton doc="journals" id={d.id} /></>} />
      {d?.purpose === 'CLOSING_STOCK' && (
        <Alert tone="info">
          Proposed by the year-end close from the Stock Valuation: check it, then submit it; another user approves it. Its amounts are not typed. {d.reversals?.length ? `Reversed by ${d.reversals[0].docNo} on ${formatDate(d.reversals[0].docDate)}.` : 'Approving it also posts its reversal on the first day of the next year.'}
        </Alert>
      )}
      {d?.purpose === 'CLOSING_STOCK_REVERSAL' && <Alert tone="info">The opening stock: the closing-stock journal {d.reversalOf?.docNo} of the year before, reversed. Cancelling that journal cancels this one.</Alert>}
      {d && d.purpose !== 'CLOSING_STOCK_REVERSAL' && <AccActions<Journal> path={PATH} resource="acc.journal" label="Journal" d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Reference number" htmlFor="refNo"><Input id="refNo" maxLength={60} value={form.refNo} onChange={(e) => setForm({ ...form, refNo: e.target.value })} /></Field>
            <Field label="Reason for the adjustment" htmlFor="adjustReason"><Input id="adjustReason" maxLength={500} value={form.adjustReason} onChange={(e) => setForm({ ...form, adjustReason: e.target.value })} /></Field>
            <Field label="Narration" htmlFor="narration" className="sm:col-span-3"><Textarea id="narration" rows={2} maxLength={1000} value={form.narration} onChange={(e) => setForm({ ...form, narration: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            {form.lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 border-b border-border pb-3 lg:grid-cols-[2fr_9rem_9rem_1fr_auto]">
                <Field label={`Ledger, line ${i + 1}`} htmlFor={`ledger-${i}`}>
                  <RefSelect<AccRef & { isActive?: boolean }> id={`ledger-${i}`} endpoint="/masters/ledgers" filter={{ usable: 'true' }} searchable value={l.ledgerId}
                    label={(r) => `${r.code} · ${r.name}`} current={d?.lines.find((x) => x.ledgerId === l.ledgerId)?.ledger} onChange={(v) => setLine(i, { ledgerId: v ?? '' })} />
                </Field>
                <Field label="Debit (₹)" htmlFor={`debit-${i}`}><Input id={`debit-${i}`} type="number" min={0} step="0.01" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value })} /></Field>
                <Field label="Credit (₹)" htmlFor={`credit-${i}`}><Input id={`credit-${i}`} type="number" min={0} step="0.01" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 3} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyJournalLine()] })}>Add line</Button>
              <div role="group" aria-label="Totals" className="flex flex-wrap gap-6">
                <span>Debit total <strong>{formatINR(totals.debit)}</strong></span>
                <span>Credit total <strong>{formatINR(totals.credit)}</strong></span>
                <span className={totals.difference ? 'text-destructive' : undefined}>Difference <strong>{formatINR(Math.abs(totals.difference))}{totals.difference ? (totals.difference > 0 ? ' Dr' : ' Cr') : ''}</strong></span>
              </div>
            </div>
          </Card>
          {d?.reason && <Alert tone="info">{d.status === 'RJ' ? 'Rejected' : 'Note'}: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Record d={d} />}
    </>
  );
}

function Record({ d }: { d: Journal }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given when posted'}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Reference">{d.refNo ?? '—'}</Info>
        <Info label="Reason for the adjustment">{d.adjustReason}</Info>
        <Info label="Debit total">{formatINR(d.totalDebit)}</Info>
        <Info label="Credit total">{formatINR(d.totalCredit)}</Info>
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Approved by">{d.authByName ?? '—'}</Info>
        {d.narration && <Info label="Narration">{d.narration}</Info>}
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Ledger</th><th className="px-3 py-2 text-right">Debit</th><th className="px-3 py-2 text-right">Credit</th><th className="px-3 py-2">Remarks</th></tr>
          </thead>
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={l.id ?? i} className="border-t border-border">
                <td className="px-3 py-2">{i + 1}</td>
                <td className="px-3 py-2">{l.ledger.code}: {l.ledger.name}</td>
                <td className="px-3 py-2 text-right">{Number(l.debit) ? formatINR(l.debit) : ''}</td>
                <td className="px-3 py-2 text-right">{Number(l.credit) ? formatINR(l.credit) : ''}</td>
                <td className="px-3 py-2">{l.remarks ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <PostingsTable postings={d.postings} />
    </div>
  );
}
