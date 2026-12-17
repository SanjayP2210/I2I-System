import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accDocActionRefusal, NOTE_KINDS, NOTE_REASONS, NoteKind, NoteReason } from '@erp/shared';
import { api, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import type { AccRef, EinvoiceJob, Invoice, Note, NoteApplicable, NoteSource, NoteSourceDetail, VendorBill } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { AllocationDraft, allocationLines, amountOf } from './accountsForm';
import { AccActions, AccStatusBadge, PostingsTable } from './accountsUi';
import { canRetryNoteEinvoice, emptyNoteForm, formFromNote, noteApplyProblem, noteBasic, noteBody, NoteForm, NoteFormLine, noteLinesFromSource, noteProblem, noteQcOf, noteRejectedIncluded } from './payablesForm';
import { EinvoiceBadge } from '../dispatch/dispatchUi';
import { GridCard, Td } from './payablesUi';

const PATH = '/accounts/notes';
const SOURCE_PAGE: Record<NoteKind, string> = { DEBIT: '/accounts/vendor-bills', CREDIT: '/dispatch/invoices' };

/** Item names of the source's lines (the bill or invoice, when the user may open it), by line id. */
function useSourceLabels(kind: NoteKind, sourceId: string) {
  const { user } = useAuth();
  const allowed = kind === 'DEBIT' ? can(user, 'acc.vendor_bill.view') : can(user, 'dis.invoice.view');
  const q = useQuery({
    queryKey: ['note-source-labels', kind, sourceId],
    queryFn: async () => {
      const lines = kind === 'DEBIT' ? (await api<VendorBill>(`/accounts/vendor-bills/${sourceId}`)).lines : (await api<Invoice>(`/dispatch/invoices/${sourceId}`)).lines;
      return Object.fromEntries(lines.map((l) => [l.id, l.item ? `${l.item.code} · ${l.item.name}` : ''])) as Record<string, string>;
    },
    enabled: allowed && !!sourceId,
    staleTime: 60_000,
  });
  return q.data ?? {};
}

/**
 * /accounts/notes/new and /accounts/notes/:id: a debit note (against a posted vendor bill: rejection, short supply, rate
 * difference) or a credit note (against an issued sales invoice: sales return, discount). The source's lines are listed
 * with what earlier notes took and the room left; the user gives a quantity (and a rate when different) on the lines
 * the note is about; a debit note for rejected goods names the QC rejection memo. Approval posts it and adjusts the
 * source's open bill; what the bill no longer owes stays unadjusted.
 */
export default function NotePage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // While a credit note's IRN job runs in the background, the record refreshes itself every few seconds.
  const doc = useQuery({
    queryKey: ['note', id], queryFn: () => api<Note>(`${PATH}/${id}`), enabled: !isNew,
    refetchInterval: (q) => (['PENDING', 'CANCEL_PENDING'].includes(q.state.data?.einvoiceStatus ?? '') ? 3000 : false),
  });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.note.create') : !!d && can(user, 'acc.note.edit') && !accDocActionRefusal('Note', d.status, 'edit');
  const [form, setForm] = useState<NoteForm>(emptyNoteForm());
  useEffect(() => { if (d) setForm(formFromNote(d)); }, [d]);
  const set = <K extends keyof NoteForm>(k: K, v: NoteForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i: number, patch: Partial<NoteFormLine>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const sources = useQuery({
    queryKey: ['note-sources', form.kind, form.partyId],
    queryFn: () => api<{ items: NoteSource[] }>(`${PATH}/sources${qs({ kind: form.kind, partyId: form.partyId || undefined })}`),
    enabled: editable,
  });
  const detail = useQuery({
    queryKey: ['note-source', form.kind, form.sourceId, d?.id],
    queryFn: () => api<NoteSourceDetail>(`${PATH}/sources/${form.kind}/${form.sourceId}${qs({ exceptNoteId: d?.id })}`),
    enabled: editable && !!form.sourceId,
  });
  const srcLines = detail.data?.lines ?? [];
  useEffect(() => { if (detail.data) setForm((f) => ({ ...f, lines: noteLinesFromSource(detail.data.lines, f.lines) })); }, [detail.data]);
  const labels = useSourceLabels(form.kind, form.sourceId);

  const done = async (r: Note) => {
    qc.setQueryData(['note', r.id], r);
    await qc.invalidateQueries({ queryKey: ['note'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['note-sources'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  // A credit note of a sales return starts at what QC accepted; the page shows what QC rejected beside it.
  const qcOf = noteQcOf(d);
  const rejectedIn = noteRejectedIncluded(form, qcOf);
  const problem = noteProblem(form, srcLines, qcOf);
  const save = useMutation({ mutationFn: () => api<Note>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: noteBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const kindLabel = NOTE_KINDS[form.kind];
  const srcRows = sources.data?.items ?? [];
  const chosen = srcRows.find((s) => s.id === form.sourceId);

  return (
    <>
      <PageHeader title={isNew ? 'New debit or credit note' : `${NOTE_KINDS[d!.kind]} ${d!.docNo ?? '(not posted yet)'}`}
        description={d ? `${d.party.name} · against ${d.sourceNo ?? '—'} · ${formatINR(d.total)}` : 'A debit note against a posted vendor bill, or a credit note against an issued sales invoice'}
        actions={d && <><div className="flex gap-2"><AccStatusBadge status={d.status} />{d.einvoiceStatus !== 'NOT_REQUIRED' && <EinvoiceBadge status={d.einvoiceStatus} />}</div><PrintButton doc="notes" id={d.id} /></>} />
      {d && <AccActions<Note> path={PATH} resource="acc.note" label="Note" d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Kind" htmlFor="kind">
              <Select id="kind" value={form.kind} disabled={!isNew} onChange={(e) => setForm({ ...emptyNoteForm(e.target.value as NoteKind, form.docDate) })}>
                {(Object.keys(NOTE_KINDS) as NoteKind[]).map((k) => <option key={k} value={k}>{NOTE_KINDS[k]}</option>)}
              </Select>
            </Field>
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            <Field label="Reason" htmlFor="noteReason">
              <Select id="noteReason" value={form.noteReason} onChange={(e) => set('noteReason', e.target.value as NoteReason)}>
                {(Object.keys(NOTE_REASONS) as NoteReason[]).map((r) => <option key={r} value={r}>{NOTE_REASONS[r]}</option>)}
              </Select>
            </Field>
            <Field label={form.kind === 'DEBIT' ? 'Vendor (narrows the bills)' : 'Customer (narrows the invoices)'} htmlFor="partyId">
              <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={form.kind === 'DEBIT' ? { vendor: 'true' } : { customer: 'true' }} searchable
                allowEmpty emptyLabel="Any" value={form.partyId} label={(p) => `${p.code} · ${p.name}`} current={d?.party ?? null}
                onChange={(v) => setForm((f) => ({ ...f, partyId: v ?? '', sourceId: '', lines: [] }))} />
            </Field>
            <Field label={form.kind === 'DEBIT' ? 'Posted vendor bill' : 'Issued sales invoice'} htmlFor="sourceId" className="sm:col-span-2"
              hint={chosen ? `Total ${formatINR(chosen.total)} · noted before ${formatINR(chosen.noted)} · room ${formatINR(chosen.room)}` : 'The last 50 of the branch, newest first'}>
              <Select id="sourceId" value={form.sourceId} onChange={(e) => setForm((f) => ({ ...f, sourceId: e.target.value, lines: [] }))}>
                <option value="">—</option>
                {d && !srcRows.some((s) => s.id === d.sourceId) && <option value={d.sourceId}>{d.sourceNo ?? '(source)'}</option>}
                {srcRows.map((s) => (
                  <option key={s.id} value={s.id}>{s.docNo ?? '—'}{s.ref ? ` (vendor bill ${s.ref})` : ''} · {formatDate(s.docDate)} · {s.partyName} · {formatINR(s.total)}</option>
                ))}
              </Select>
            </Field>
            <Field label={form.kind === 'DEBIT' ? "Vendor's reference (optional)" : 'Reference (optional)'} htmlFor="refNo"><Input id="refNo" maxLength={60} value={form.refNo} onChange={(e) => set('refNo', e.target.value)} /></Field>
            <Field label="Reference date" htmlFor="refDate"><Input id="refDate" type="date" value={form.refDate} onChange={(e) => set('refDate', e.target.value)} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          {form.sourceId && (
            <Card className="space-y-3 overflow-x-auto">
              <h2 className="text-sm font-semibold">Lines of {chosen?.docNo ?? d?.sourceNo ?? 'the document'}</h2>
              <SaveError error={detail.error} />
              {detail.isLoading ? <Loading /> : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1">Item</th><th className="px-2 py-1 text-right">Qty</th><th className="px-2 py-1 text-right">Rate</th><th className="px-2 py-1 text-right">GST %</th>
                      <th className="px-2 py-1 text-right">Noted before</th><th className="px-2 py-1 text-right">Room</th>
                      {qcOf && <><th className="px-2 py-1 text-right">QC accepted</th><th className="px-2 py-1 text-right">QC rejected</th></>}
                      <th className="px-2 py-1">Note quantity</th><th className="px-2 py-1">Rate (₹)</th>
                      {form.kind === 'DEBIT' && <th className="px-2 py-1">QC rejection memo</th>}<th className="px-2 py-1">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.lines.map((l, i) => {
                      const s = srcLines.find((x) => x.id === l.sourceLineId);
                      return (
                        <tr key={l.sourceLineId} className="border-t border-border align-top">
                          <Td>{labels[l.sourceLineId] ?? `Line ${i + 1}`}</Td>
                          <Td right>{s?.qty ?? '—'}</Td>
                          <Td right>{s ? formatINR(s.rate) : '—'}</Td>
                          <Td right>{s?.gstRate ?? '—'}</Td>
                          <Td right>{s?.noted ?? '—'}</Td>
                          <Td right>{s?.room ?? '—'}</Td>
                          {qcOf && <><Td right>{qcOf.get(l.sourceLineId)?.accepted ?? 0}</Td><Td right>{qcOf.get(l.sourceLineId)?.rejected ?? 0}</Td></>}
                          <td className="px-2 py-1"><Input aria-label={`Note quantity, line ${i + 1}`} className="w-24 text-right" type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                          <td className="px-2 py-1"><Input aria-label={`Rate, line ${i + 1}`} className="w-28 text-right" type="number" min={0} step="0.0001" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></td>
                          {form.kind === 'DEBIT' && (
                            <td className="px-2 py-1">
                              <Select aria-label={`Rejection memo, line ${i + 1}`} value={l.rejectionMemoId} onChange={(e) => setLine(i, { rejectionMemoId: e.target.value })}>
                                <option value="">None</option>
                                {(s?.rejectionMemos ?? []).map((m) => <option key={m.id} value={m.id}>{m.docNo ?? '—'} ({amountOf(m.qty)})</option>)}
                              </Select>
                            </td>
                          )}
                          <td className="px-2 py-1"><Input aria-label={`Remarks, line ${i + 1}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {qcOf && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    The quantities start at what QC accepted of the goods returned on {d?.salesReturn?.docNo}. Goods QC rejected are credited only with a reason, up to what came back.
                  </p>
                  {rejectedIn > 0 && (
                    <Field label={`Reason for crediting ${rejectedIn} QC-rejected`} htmlFor="qcRejectedReason" hint="Kept on the note and in the audit log">
                      <Textarea id="qcRejectedReason" rows={2} maxLength={500} value={form.qcRejectedReason} onChange={(e) => set('qcRejectedReason', e.target.value)} />
                    </Field>
                  )}
                </div>
              )}
              <p className="text-sm" role="status" aria-label="Note value">Basic value <strong>{formatINR(noteBasic(form))}</strong> <span className="text-xs text-muted-foreground">(GST of the source lines is added when saved)</span></p>
            </Card>
          )}
          {d?.reason && <Alert tone="info">{d.status === 'RJ' ? 'Rejected' : 'Note'}: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? `Save ${kindLabel.toLowerCase()} as draft` : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Record d={d} />}
      {d && <ApplyLeftover d={d} onDone={done} />}
      {d && d.kind === 'CREDIT' && d.einvoiceStatus !== 'NOT_REQUIRED' && can(user, 'acc.note_einvoice.view') && <NoteEinvoice d={d} onDone={done} />}
    </>
  );
}

function Record({ d }: { d: Note }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given when posted'}</Info>
        <Info label="Kind">{NOTE_KINDS[d.kind]}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Party">{d.party.code}: {d.party.name}</Info>
        <Info label="Against"><Link className="underline" to={`${SOURCE_PAGE[d.kind]}/${d.sourceId}`}>{d.sourceNo ?? '—'}</Link></Info>
        <Info label="Reason">{NOTE_REASONS[d.noteReason as NoteReason] ?? d.noteReason}</Info>
        <Info label="Reference">{d.refNo ? `${d.refNo}${d.refDate ? `, ${formatDate(d.refDate)}` : ''}` : '—'}</Info>
        <Info label="Basic">{formatINR(d.basic)}</Info>
        {d.intraState ? (
          <>
            <Info label="CGST">{formatINR(d.cgstTotal)}</Info>
            <Info label="SGST">{formatINR(d.sgstTotal)}</Info>
          </>
        ) : <Info label="IGST">{formatINR(d.igstTotal)}</Info>}
        <Info label="Tax">{formatINR(d.taxTotal)}</Info>
        <Info label="Total"><strong>{formatINR(d.total)}</strong></Info>
        <Info label="Adjusted on the bill">{formatINR(d.adjustedAmount)}</Info>
        <Info label="Unadjusted">{formatINR(d.unadjusted)}</Info>
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Approved by">{d.authByName ?? '—'}</Info>
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
        {d.salesReturn && <Info label="Sales return"><Link className="underline" to={`/service/returns/${d.salesReturn.id}`}>{d.salesReturn.docNo}</Link></Info>}
        {d.qcRejectedReason && <Info label="Credits goods QC rejected because">{d.qcRejectedReason}</Info>}
      </Card>
      {!!d.allocations?.length && (
        <GridCard title="Settled by this note" head={['Bill or invoice', 'Amount', 'Status']}>
          {d.allocations.map((a) => (
            <tr key={a.id} className="border-t border-border">
              <Td mono>{a.openItem.docNo ?? '—'}</Td>
              <Td right>{formatINR(a.amount)}</Td>
              <Td>{a.status === 'ACTIVE' ? 'Settled' : a.status === 'RELEASED' ? 'Released' : 'Planned'}</Td>
            </tr>
          ))}
        </GridCard>
      )}
      <GridCard title="Lines" head={['#', 'Item', 'Qty', ...(d.salesReturn ? ['QC accepted', 'QC rejected'] : []), 'Rate', 'Amount', 'GST %', 'Tax', 'Rejection memo', 'Remarks']}>
        {d.lines.map((l) => (
          <tr key={l.id} className="border-t border-border">
            <Td>{l.seq}</Td>
            <Td>{l.item?.code} <span className="text-xs text-muted-foreground">{l.item?.name} · {l.uom?.code}</span></Td>
            <Td right>{amountOf(l.qty)}</Td>
            {d.salesReturn && <><Td right>{l.qcAccepted ?? 0}</Td><Td right>{l.qcRejected ?? 0}</Td></>}
            <Td right>{formatINR(l.rate)}</Td>
            <Td right>{formatINR(l.amount)}</Td>
            <Td right>{amountOf(l.gstRate)}</Td>
            <Td right>{formatINR(amountOf(l.cgstAmount) + amountOf(l.sgstAmount) + amountOf(l.igstAmount))}</Td>
            <Td mono>{l.rejectionMemo ? `${l.rejectionMemo.docNo ?? '—'} (${amountOf(l.rejectionMemo.qty)})` : '—'}</Td>
            <Td>{l.remarks ?? ''}</Td>
          </tr>
        ))}
      </GridCard>
      <PostingsTable postings={d.postings} />
    </div>
  );
}

/**
 * 4c-1: a posted note's unadjusted amount (its bill or invoice was already settled) applied to other open bills
 * (debit note) or invoices (credit note) of the same party, on the page: amounts typed per bill, or oldest first.
 */
function ApplyLeftover({ d, onDone }: { d: Note; onDone: (r: Note) => void }) {
  const { user } = useAuth();
  const left = amountOf(d.unadjusted);
  const show = d.status === 'AU' && left > 0 && can(user, 'acc.note.edit');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<AllocationDraft>({});
  const bills = useQuery({ queryKey: ['note', d.id, 'applicable', d.rowVersion], queryFn: () => api<NoteApplicable>(`${PATH}/${d.id}/applicable`), enabled: show && open });
  useEffect(() => { if (bills.data) setDraft(Object.fromEntries(bills.data.suggested.map((s) => [s.openItemId, String(s.amount)]))); }, [bills.data]);
  const items = bills.data?.items ?? [];
  const problem = noteApplyProblem(left, draft, items);
  const apply = useMutation({
    mutationFn: () => api<Note>(`${PATH}/${d.id}/apply`, { method: 'POST', json: { rowVersion: d.rowVersion, allocations: allocationLines(draft) } }),
    onSuccess: (r) => { setOpen(false); onDone(r); },
  });
  if (!show) return null;
  const what = d.kind === 'DEBIT' ? 'bills' : 'invoices';
  return (
    <Card className="mt-4 max-w-6xl space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Unadjusted {formatINR(d.unadjusted)}</h2>
        {!open && <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Apply to other {what}</Button>}
        <span className="text-xs text-muted-foreground">Settles other open {what} of {d.party.name} in this branch; cancelling the note releases them.</span>
      </div>
      {open && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); apply.mutate(); }}>
          {bills.isLoading ? <Loading /> : !items.length ? <p className="text-sm text-muted-foreground">No open {what} of this party in the branch.</p> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-2 py-1">Number</th><th className="px-2 py-1">Date</th><th className="px-2 py-1">Due</th><th className="px-2 py-1 text-right">Outstanding</th><th className="px-2 py-1">Apply (₹)</th></tr>
              </thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.id} className="border-t border-border">
                    <Td mono>{b.docNo ?? '—'}</Td><Td>{formatDate(b.docDate)}</Td><Td>{formatDate(b.dueDate)}</Td><Td right>{formatINR(b.outstanding)}</Td>
                    <td className="px-2 py-1"><Input aria-label={`Apply to ${b.docNo ?? 'bill'}`} className="w-32 text-right" type="number" min={0} step="0.01" value={draft[b.id] ?? ''} onChange={(e) => setDraft((x) => ({ ...x, [b.id]: e.target.value }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={apply.error ?? bills.error} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={apply.isPending || !!problem}>{apply.isPending ? 'Applying…' : 'Apply'}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/** 4c-1: a credit note's e-invoice: the IRN and acknowledgement once the background GSP job is done, its jobs, and Retry for a failed job. */
function NoteEinvoice({ d, onDone }: { d: Note; onDone: (r: Note) => void }) {
  const { user } = useAuth();
  const jobs = useQuery({ queryKey: ['note', d.id, 'einvoice', d.einvoiceStatus], queryFn: () => api<EinvoiceJob[]>(`${PATH}/${d.id}/einvoice`) });
  const retry = useMutation({ mutationFn: () => api<Note>(`${PATH}/${d.id}/einvoice/retry`, { method: 'POST', json: { rowVersion: d.rowVersion } }), onSuccess: onDone });
  return (
    <Card className="mt-4 max-w-6xl space-y-3" aria-label="E-invoice">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">E-invoice (credit note)</h2>
        <EinvoiceBadge status={d.einvoiceStatus} />
        {canRetryNoteEinvoice(user, d.status, d.einvoiceStatus) && <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>{retry.isPending ? 'Queuing…' : 'Retry'}</Button>}
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        <Info label="IRN"><span className="break-all font-mono text-xs" data-testid="irn">{d.irn ?? '—'}</span></Info>
        <Info label="Ack no">{d.ackNo ? `${d.ackNo}${d.ackDate ? `, ${formatDateTime(d.ackDate)}` : ''}` : '—'}</Info>
        <Info label="IRN cancelled">{d.irnCancelledAt ? formatDateTime(d.irnCancelledAt) : '—'}</Info>
      </div>
      <SaveError error={retry.error} />
      {!!jobs.data?.length && (
        <table className="w-full text-xs">
          <thead className="text-left uppercase tracking-wide text-muted-foreground"><tr><th className="py-1">Job</th><th>Provider</th><th>Status</th><th>Attempts</th><th>Queued</th><th>Error</th></tr></thead>
          <tbody>
            {jobs.data.map((j) => (
              <tr key={j.id} className="border-t border-border">
                <td className="py-1">{j.operation === 'GENERATE' ? 'Generate IRN' : 'Cancel IRN'}</td><td>{j.provider}</td><td>{j.status}</td>
                <td>{j.attempts} of {j.maxAttempts}</td><td>{formatDateTime(j.createdAt)}</td><td className="text-danger">{j.error ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
