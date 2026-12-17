import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { claimTypeOfPath, EXPENSE_CLAIM_TYPES, EXPENSE_PAYMENT_STATES, EXPENSE_STATUS_LABEL, TRAVEL_MODES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { ActionBar } from '../quality/ActionBar';
import { FLOW_ACT_LABEL } from '../service/aftersalesForm';
import { LineTable } from '../service/aftersalesUi';
import { emptyExpense, emptyLine, ExpenseClaim, ExpenseForm, expenseActions, expenseEditable, expenseFormError, ExpenseLineForm, expensePayload, expenseTotal, toExpenseForm } from './expenseForm';

type Ref = { id: string; code: string; name: string };
const today = () => new Date().toISOString().slice(0, 10);

/**
 * /expenses/:type/new and /:id (5h): one claim of the signed-in user. The form while it is a draft or rejected; then the
 * record with Submit (the claimant), Approve and Reject (the reporting head), and what Accounts has paid.
 */
export default function ExpensePage() {
  const { type: slug, id } = useParams();
  const type = claimTypeOfPath(slug ?? '');
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const cfg = type ? EXPENSE_CLAIM_TYPES[type] : null;
  const path = cfg?.path ?? '';
  const doc = useQuery({ queryKey: ['expense-claim', id], queryFn: () => api<ExpenseClaim>(`/expenses/${path}/${id}`), enabled: !!id && !!cfg });
  const advances = useQuery({ queryKey: ['open-advances'], queryFn: () => api<{ items: { id: string; docNo: string; total: string; purpose: string }[] }>('/expenses/tour-advances/open-advances'), enabled: type === 'TA' && can(user, 'exp.tour_advance.view') });
  const d = doc.data;
  const [f, setF] = useState<ExpenseForm>(() => emptyExpense(today()));
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (d) setF(toExpenseForm(d)); }, [d]);
  if (!type || !cfg) return <Alert>Unknown kind of claim.</Alert>;
  const editable = !id ? can(user, `${cfg.docType}.create`) : !!d && expenseEditable(user, type, d);
  const set = (p: Partial<ExpenseForm>) => setF((x) => ({ ...x, ...p }));
  const setLine = (i: number, p: Partial<ExpenseLineForm>) => set({ lines: f.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const done = async (r: ExpenseClaim) => { qc.setQueryData(['expense-claim', r.id], r); await qc.invalidateQueries({ queryKey: [`expenses-${path}`] }); };
  const save = useMutation({
    mutationFn: () => api<ExpenseClaim>(id ? `/expenses/${path}/${id}` : `/expenses/${path}`, { method: id ? 'PUT' : 'POST', json: { ...expensePayload(type, f), ...(id ? { rowVersion: d!.rowVersion } : {}) } }),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`/expenses/${path}/${r.id}`, { replace: true }); },
  });
  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const advance = type === 'TOUR_ADVANCE';
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'the reporting head'}; the person who made the claim cannot approve it.` : null;

  return (
    <>
      <PageHeader title={d ? `${cfg.label} ${d.docNo}` : `New ${cfg.label.toLowerCase()}`} description={d ? `${d.user.fullName} · ${d.branch?.name}` : advance ? 'Money asked for before a tour' : 'Your own claim: your reporting head approves it'}
        actions={d && <><DocStatusBadge status={d.status} labels={EXPENSE_STATUS_LABEL} /><PrintButton doc={EXPENSE_CLAIM_TYPES[type].path} id={d.id} /></>} />
      {d && <ActionBar path={`/expenses/${path}`} d={d} available={expenseActions(user, type, d)} labels={FLOW_ACT_LABEL} note={note} onDone={done} />}
      <div className="max-w-5xl space-y-4">
        {d && !editable && (
          <>
            <Card className="grid gap-3 text-sm sm:grid-cols-4">
              <Info label="Date">{formatDate(d.docDate)}</Info><Info label="Claimant">{d.user.fullName}</Info><Info label="Reporting head">{d.reportingHeadName ?? 'None: any approver'}</Info><Info label="Total">{formatINR(d.total)}</Info>
              <Info label="Purpose">{d.purpose}</Info><Info label="Paid to">{d.payeeParty.name}</Info>
              {d.tourFrom && <Info label="Tour">{formatDate(d.tourFrom)} to {formatDate(d.tourTo)}</Info>}{d.vehicleNo && <Info label="Vehicle">{d.vehicleNo}</Info>}
              {d.tourAdvance && <Info label="Settles advance"><Link className="underline" to={`/expenses/tour-advances/${d.tourAdvance.id}`}>{d.tourAdvance.docNo}</Link> ({formatINR(d.tourAdvance.total)})</Info>}
              {d.advanceBills.length > 0 && <Info label="Settled by">{d.advanceBills.map((b) => <Link key={b.id} className="mr-2 underline" to={`/expenses/ta-bills/${b.id}`}>{b.docNo}</Link>)}</Info>}
              <Info label="Approved by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
              {d.owed && <Info label="Accounts">{EXPENSE_PAYMENT_STATES[d.owed.state]}: {formatINR(d.owed.paid)} of {formatINR(d.owed.amount)}{can(user, 'acc.payment.view') && <Link className="ml-2 underline" to="/accounts/vendor-payments">Payments</Link>}</Info>}
              {advance && d.status === 'AU' && <Info label="Accounts">Paid as an advance to {d.payeeParty.name} (Vendor Payments), then allocated to the T.A. bill</Info>}
              {d.remarks && <Info label="Remarks">{d.remarks}</Info>}{d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            </Card>
            <LineTable head={advance ? ['#', 'Description', 'Amount'] : ['#', 'Date', 'Description', 'Expense head', type === 'PETROL' ? 'Km × rate' : 'Route', 'Amount']}
              rows={d.lines.map((l) => advance ? [l.seq, l.description, formatINR(l.amount)] : [l.seq, formatDate(l.lineDate), l.description, l.ledger ? `${l.ledger.code} · ${l.ledger.name}` : '—',
                type === 'PETROL' ? `${Number(l.qty)} × ${Number(l.rate)}` : [l.fromPlace, l.toPlace].filter(Boolean).join(' to ') + (l.mode ? ` (${TRAVEL_MODES[l.mode as keyof typeof TRAVEL_MODES] ?? l.mode})` : '') || '—', formatINR(l.amount)])} />
            {d.postings && d.postings.length > 0 && <LineTable head={['Ledger', 'Debit', 'Credit']} rows={d.postings.map((p) => [`${p.ledgerCode} · ${p.ledgerName}${p.reversal ? ' (reversal)' : ''}`, Number(p.debit) ? formatINR(p.debit) : '', Number(p.credit) ? formatINR(p.credit) : ''])} />}
          </>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const why = expenseFormError(type, f); setProblem(why); if (!why) save.mutate(); }}>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={f.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <Field label="Paid to (your account)" htmlFor="payee" className="sm:col-span-2" hint="Your vendor account in Party Master">
                <RefSelect<Ref> id="payee" endpoint="/masters/parties" filter={{ usable: 'true', vendor: 'true' }} searchable value={f.payeePartyId} onChange={(v, row) => set({ payeePartyId: v, payee: row ?? null })} label={(p) => `${p.code} · ${p.name}`} current={f.payee} />
              </Field>
              {type === 'PETROL' && <Field label="Vehicle no" htmlFor="vehicleNo"><Input id="vehicleNo" maxLength={20} value={f.vehicleNo} onChange={(e) => set({ vehicleNo: e.target.value })} /></Field>}
              <Field label="Purpose" htmlFor="purpose" className="sm:col-span-4"><Input id="purpose" maxLength={500} value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} /></Field>
              {(type === 'TOUR_ADVANCE' || type === 'TA') && (<>
                <Field label="Tour from" htmlFor="tourFrom"><Input id="tourFrom" type="date" value={f.tourFrom} onChange={(e) => set({ tourFrom: e.target.value })} /></Field>
                <Field label="Tour to" htmlFor="tourTo"><Input id="tourTo" type="date" value={f.tourTo} onChange={(e) => set({ tourTo: e.target.value })} /></Field>
              </>)}
              {type === 'TA' && (
                <Field label="Tour advance it settles" htmlFor="tourAdvanceId" className="sm:col-span-2">
                  <Select id="tourAdvanceId" value={f.tourAdvanceId ?? ''} onChange={(e) => set({ tourAdvanceId: e.target.value || null })}><option value="">None</option>{(advances.data?.items ?? []).map((a) => <option key={a.id} value={a.id}>{a.docNo} · {formatINR(a.total)} · {a.purpose}</option>)}</Select>
                </Field>
              )}
              <Field label="Remarks" htmlFor="remarks" className="sm:col-span-4"><Textarea id="remarks" rows={2} maxLength={1000} value={f.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
            </Card>
            <Card className="space-y-2">
              <div className="flex items-center justify-between text-sm font-medium"><span>{advance ? 'Amount asked for' : 'Expenses'}</span><span>Total {formatINR(expenseTotal(type, f))}</span></div>
              {f.lines.map((l, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-12">
                  {!advance && <Field label="Date" htmlFor={`d-${i}`} className="sm:col-span-2"><Input id={`d-${i}`} type="date" value={l.lineDate} onChange={(e) => setLine(i, { lineDate: e.target.value })} /></Field>}
                  <Field label="Description" htmlFor={`desc-${i}`} className={advance ? 'sm:col-span-8' : 'sm:col-span-3'}><Input id={`desc-${i}`} maxLength={300} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
                  {!advance && <Field label="Expense head" htmlFor={`led-${i}`} className="sm:col-span-3"><RefSelect<Ref> id={`led-${i}`} endpoint="/masters/ledgers" filter={{ usable: 'true', group: 'EXPENSE' }} searchable value={l.ledgerId} onChange={(v, row) => setLine(i, { ledgerId: v, ledger: row ?? null })} label={(x) => `${x.code} · ${x.name}`} current={l.ledger} /></Field>}
                  {type === 'PETROL' ? (<>
                    <Field label="Km" htmlFor={`km-${i}`} className="sm:col-span-1"><Input id={`km-${i}`} type="number" min={0} step="any" value={l.km} onChange={(e) => setLine(i, { km: e.target.value })} /></Field>
                    <Field label="Rate per km (₹)" htmlFor={`rk-${i}`} className="sm:col-span-2"><Input id={`rk-${i}`} type="number" min={0} step="any" value={l.ratePerKm} onChange={(e) => setLine(i, { ratePerKm: e.target.value })} /></Field>
                  </>) : (
                    <Field label="Amount (₹)" htmlFor={`amt-${i}`} className="sm:col-span-2"><Input id={`amt-${i}`} type="number" min={0} step="0.01" value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} /></Field>
                  )}
                  {type === 'TA' && (<>
                    <Field label="From" htmlFor={`from-${i}`} className="sm:col-span-2"><Input id={`from-${i}`} maxLength={100} value={l.fromPlace} onChange={(e) => setLine(i, { fromPlace: e.target.value })} /></Field>
                    <Field label="To" htmlFor={`to-${i}`} className="sm:col-span-2"><Input id={`to-${i}`} maxLength={100} value={l.toPlace} onChange={(e) => setLine(i, { toPlace: e.target.value })} /></Field>
                    <Field label="Mode" htmlFor={`mode-${i}`} className="sm:col-span-2"><Select id={`mode-${i}`} value={l.mode} onChange={(e) => setLine(i, { mode: e.target.value })}><option value="">—</option>{Object.entries(TRAVEL_MODES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                  </>)}
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ lines: f.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => set({ lines: [...f.lines, emptyLine(f.docDate)] })}>Add line</Button>
            </Card>
            {problem && <Alert>{problem}</Alert>}
            <SaveError error={save.error} />
            <div className="flex gap-2"><Button type="submit" disabled={save.isPending}>{id ? 'Save changes' : 'Save draft'}</Button><Button type="button" variant="ghost" onClick={() => navigate(`/expenses?type=${type}`)}>Back</Button></div>
          </form>
        )}
      </div>
    </>
  );
}
