import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { accDocActionRefusal } from '@erp/shared';
import { api, ApiError, download, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, OpeningBalance, OpeningRow, Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { AccActions, AccStatusBadge } from './accountsUi';
import { emptyOpeningForm, emptyOpeningLine, formFromOpening, openingBody, OpeningForm, OpeningFormLine, openingProblem, openingTotals } from './payablesForm';
import { GridCard, Td } from './payablesUi';

const PATH = '/accounts/opening-balances';
type PartyPick = AccRef & { isActive?: boolean; type: string; ledger?: AccRef | null };
type LedgerPick = AccRef & { isActive?: boolean };

/** The difference as Dr or Cr: what the suspense ledger takes to balance the entry. */
const drCrText = (n: number) => (n ? `${formatINR(Math.abs(n))} ${n > 0 ? 'Dr' : 'Cr'}` : formatINR(0));

/**
 * /accounts/opening-balances/new and /accounts/opening-balances/:id: one entry per branch and year. Lines are ledger
 * balances, or a party's open bill (customer: debit, vendor: credit; its number is needed; the party's own ledger takes
 * it). Running Dr and Cr totals and the difference the suspense ledger takes. Approval posts it on the year's first
 * day, makes the open bills and locks the entry (read-only after that).
 */
export default function OpeningPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['opening', id], queryFn: () => api<OpeningBalance>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.opening_balance.create') : !!d && !d.locked && can(user, 'acc.opening_balance.edit') && !accDocActionRefusal('Opening balance', d.status, 'edit');
  const [form, setForm] = useState<OpeningForm>(emptyOpeningForm());
  useEffect(() => { if (d) setForm(formFromOpening(d)); }, [d]);
  const setLine = (i: number, patch: Partial<OpeningFormLine>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const done = async (r: OpeningBalance) => {
    qc.setQueryData(['opening', r.id], r);
    await qc.invalidateQueries({ queryKey: ['opening'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = openingProblem(form);
  const totals = openingTotals(form);
  const save = useMutation({ mutationFn: () => api<OpeningBalance>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: openingBody(form, d?.rowVersion) }), onSuccess: done });
  const exists = save.error instanceof ApiError && save.error.code === 'OPENING_EXISTS';
  /** On OPENING_EXISTS: the branch and year's live entry, to link to. */
  const live = useQuery({
    queryKey: ['opening', 'live'],
    queryFn: async () => (await api<Page<OpeningRow>>(`${PATH}?pageSize=50`)).items.find((r) => r.status !== 'CN') ?? null,
    enabled: exists,
  });
  const exporting = useMutation({ mutationFn: () => download(`${PATH}/export`, 'opening-balances.xlsx') });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New opening balance entry' : d!.docNo ? `Opening balances ${d!.docNo}` : 'Opening balances (not approved yet)'}
        description={d ? `Posted on ${formatDate(d.docDate)}, the year's first day` : "Balances at the start of the year: posted on the year's first day when approved"}
        actions={(
          <div className="flex items-center gap-2">
            {d && <AccStatusBadge status={d.status} />}
            {d && can(user, 'acc.opening_balance.export') && (
              <Button size="sm" variant="secondary" disabled={exporting.isPending} onClick={() => exporting.mutate()}><Download className="h-4 w-4" /> {exporting.isPending ? 'Exporting…' : 'Export lines'}</Button>
            )}
          </div>
        )} />
      <SaveError error={exporting.error} />
      {d?.locked && <div className="mb-4"><Alert tone="info">Locked: approved and posted. Opening balances cannot be changed or cancelled once approved.</Alert></div>}
      {d && <AccActions<OpeningBalance> path={PATH} resource="acc.opening_balance" label="Opening balance" d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="space-y-3">
            {form.lines.map((l, i) => {
              const party = !!l.partyId || l.partyType === 'PARTY';
              return (
                <div key={i} className="grid items-end gap-2 border-b border-border pb-3 lg:grid-cols-[9rem_2fr_8rem_8rem_auto]">
                  <Field label={`Line ${i + 1}`} htmlFor={`kind-${i}`}>
                    <Select id={`kind-${i}`} value={party ? 'PARTY' : 'LEDGER'}
                      onChange={(e) => setLine(i, e.target.value === 'PARTY' ? { ledgerId: '', partyId: '', partyType: 'PARTY' } : { partyId: '', partyType: '', ledgerId: '', refNo: '', refDate: '', dueDate: '' })}>
                      <option value="LEDGER">Ledger balance</option>
                      <option value="PARTY">Party open bill</option>
                    </Select>
                  </Field>
                  {party ? (
                    <Field label="Party" htmlFor={`party-${i}`}>
                      <RefSelect<PartyPick> id={`party-${i}`} endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={l.partyId}
                        label={(p) => `${p.code} · ${p.name}`} current={(d?.lines.find((x) => x.partyId === l.partyId)?.party as PartyPick | undefined) ?? null}
                        onChange={(v, row) => setLine(i, { partyId: v ?? '', partyType: v ? row?.type ?? 'PARTY' : 'PARTY', ledgerId: row?.ledger?.id ?? '' })} />
                    </Field>
                  ) : (
                    <Field label="Ledger" htmlFor={`ledger-${i}`}>
                      <RefSelect<LedgerPick> id={`ledger-${i}`} endpoint="/masters/ledgers" filter={{ usable: 'true' }} searchable value={l.ledgerId}
                        label={(r) => `${r.code} · ${r.name}`} current={d?.lines.find((x) => x.ledgerId === l.ledgerId && !x.partyId)?.ledger ?? null} onChange={(v) => setLine(i, { ledgerId: v ?? '' })} />
                    </Field>
                  )}
                  <Field label="Debit (₹)" htmlFor={`debit-${i}`}><Input id={`debit-${i}`} type="number" min={0} step="0.01" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value })} /></Field>
                  <Field label="Credit (₹)" htmlFor={`credit-${i}`}><Input id={`credit-${i}`} type="number" min={0} step="0.01" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value })} /></Field>
                  <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                  {party && (
                    <div className="grid gap-2 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-[9rem_1fr_9rem_9rem]">
                      <span className="hidden lg:block" />
                      <Field label="Bill number" htmlFor={`ref-${i}`} hint={l.partyType === 'CUSTOMER' ? 'A customer owes it: a debit' : l.partyType === 'VENDOR' ? 'We owe the vendor: a credit' : undefined}>
                        <Input id={`ref-${i}`} maxLength={40} value={l.refNo} onChange={(e) => setLine(i, { refNo: e.target.value })} />
                      </Field>
                      <Field label="Bill date" htmlFor={`refDate-${i}`}><Input id={`refDate-${i}`} type="date" value={l.refDate} onChange={(e) => setLine(i, { refDate: e.target.value })} /></Field>
                      <Field label="Due date" htmlFor={`due-${i}`}><Input id={`due-${i}`} type="date" value={l.dueDate} onChange={(e) => setLine(i, { dueDate: e.target.value })} /></Field>
                    </div>
                  )}
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyOpeningLine()] })}>Add line</Button>
              <div role="group" aria-label="Totals" className="flex flex-wrap gap-6">
                <span>Debit total <strong>{formatINR(totals.debit)}</strong></span>
                <span>Credit total <strong>{formatINR(totals.credit)}</strong></span>
                <span className={totals.suspense ? 'text-amber-700' : undefined}>To suspense <strong>{drCrText(-totals.suspense)}</strong></span>
              </div>
            </div>
            {!!totals.suspense && <p className="text-xs text-muted-foreground">The difference is posted to the opening balance suspense ledger (Ledger Mapping) to balance the entry; clear it later with a journal.</p>}
          </Card>
          <Field label="Remarks" htmlFor="remarks"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          {d?.reason && <Alert tone="info">{d.status === 'RJ' ? 'Rejected' : 'Note'}: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          {exists ? (
            <Alert>
              {errorText(save.error)}{' '}
              {live.data ? <Link className="font-medium underline" to={`${PATH}/${live.data.id}`}>Open the existing entry</Link> : <Link className="font-medium underline" to={PATH}>See the list</Link>}
            </Alert>
          ) : <SaveError error={save.error} />}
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

function Record({ d }: { d: OpeningBalance }) {
  const suspense = Number(d.suspense);
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given when approved'}</Info>
        <Info label="Posting date">{formatDate(d.docDate)}</Info>
        <Info label="Debit total">{formatINR(d.totalDebit)}</Info>
        <Info label="Credit total">{formatINR(d.totalCredit)}</Info>
        <Info label="Suspense ledger">{d.suspenseLedger ? `${d.suspenseLedger.code}: ${d.suspenseLedger.name}` : 'Not set on Ledger Mapping'}</Info>
        <Info label="Suspense takes">{drCrText(-suspense)}</Info>
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Approved by">{d.authByName ?? '—'}</Info>
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      {!!suspense && !d.suspenseLedger && <Alert>The entry does not balance and no opening balance suspense ledger is set: set it on Ledger Mapping before approval.</Alert>}
      <GridCard title="Lines" head={['#', 'Ledger', 'Party', 'Bill', 'Bill date', 'Due', 'Debit', 'Credit', 'Remarks']}>
        {d.lines.map((l) => (
          <tr key={l.id} className="border-t border-border">
            <Td>{l.seq}</Td>
            <Td>{l.ledger.code}: {l.ledger.name}</Td>
            <Td>{l.party ? `${l.party.code}: ${l.party.name}` : '—'}</Td>
            <Td mono>{l.refNo ?? '—'}</Td>
            <Td>{l.refDate ? formatDate(l.refDate) : '—'}</Td>
            <Td>{l.dueDate ? formatDate(l.dueDate) : '—'}</Td>
            <Td right>{Number(l.debit) ? formatINR(l.debit) : ''}</Td>
            <Td right>{Number(l.credit) ? formatINR(l.credit) : ''}</Td>
            <Td>{l.remarks ?? ''}</Td>
          </tr>
        ))}
      </GridCard>
    </div>
  );
}
