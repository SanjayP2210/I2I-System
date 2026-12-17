import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RETURN_DECISIONS, RETURN_REASONS, RETURN_STATUS_LABEL, ReturnDecision, ReturnReason } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { ActionBar } from '../quality/ActionBar';
import { InvoiceGoodsCard, InvoicePick, LineTable, useInvoiceGoods } from './aftersalesUi';
import { FLOW_ACT_LABEL, flowEditable, Ref } from './aftersalesForm';
import { canReceive, emptyReturn, returnActions, ReturnForm, returnFormError, ReturnLineForm, returnLineOf, returnPayload, returnValue, SalesReturn, settleChoices, toReturnForm } from './returnForm';

const PATH = '/service/returns';
const PERM = 'ser.sales_return';
const today = () => new Date().toISOString().slice(0, 10);

/** What happens to an authorised return: Stores receives the goods, QC inspects them, then the outcome is made. */
function SettlePanel({ d, onDone }: { d: SalesReturn; onDone: (r: SalesReturn) => void }) {
  const { user } = useAuth();
  const [godownId, setGodownId] = useState<string | null>(null);
  const [decision, setDecision] = useState<ReturnDecision>(d.decision);
  const act = useMutation({ mutationFn: (a: { path: string; body: object }) => api<SalesReturn>(`${PATH}/${d.id}/${a.path}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...a.body } }), onSuccess: onDone });
  const receive = canReceive(d) && can(user, 'sto.grn.create');
  const settle = !d.settleRefusal && can(user, `${PERM}.edit`);
  const choices = settleChoices(d.decision);
  return (
    <Card className="space-y-3">
      {receive && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Godown the goods come into" htmlFor="godownId" className="min-w-64">
            <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={{ branchId: user?.context.branch?.id }} value={godownId} onChange={setGodownId} label={(g) => `${g.code} · ${g.name}`} />
          </Field>
          <Button size="sm" disabled={!godownId || act.isPending} onClick={() => act.mutate({ path: 'receive', body: { godownId } })}>Receive goods (draft GRN)</Button>
        </div>
      )}
      {settle ? (
        <div className="flex flex-wrap items-end gap-3">
          {choices.length > 1 && <Field label="Decision after QC" htmlFor="settleDecision"><Select id="settleDecision" value={decision} onChange={(e) => setDecision(e.target.value as ReturnDecision)}>{choices.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
          <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: 'settle', body: { decision } })}>
            {decision === 'REPLACE' ? 'Make replacement order' : decision === 'REPAIR' ? 'Make repair job card' : 'Make credit note'}
          </Button>
          {decision === 'CREDIT' && (
            <p className="w-full text-xs text-muted-foreground">
              The credit note covers what QC accepted ({d.lines.reduce((t, l) => t + l.accepted, 0)} of {d.lines.reduce((t, l) => t + l.accepted + l.rejected, 0)} inspected). Accounts may add the QC-rejected goods on the note, with a reason.
            </p>
          )}
        </div>
      ) : d.settleRefusal && <p className="text-sm text-muted-foreground">{d.settleRefusal}.</p>}
      <SaveError error={act.error} />
    </Card>
  );
}

/**
 * /service/returns/new and /:id (10 "Sales Return"): pick the invoice, add the serial numbers or quantities that come
 * back, the reason and the decision; after approval (another user) Stores receives the goods on a return GRN, QC
 * inspects them, and the return is settled by a replacement order, repair job cards or a credit note.
 */
export default function SalesReturnPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['sales-return', id], queryFn: () => api<SalesReturn>(`${PATH}/${id}`), enabled: !!id });
  const d = doc.data;
  const editable = !id ? can(user, `${PERM}.create`) : !!d && can(user, `${PERM}.edit`) && flowEditable(d);
  const [form, setForm] = useState<ReturnForm>(() => emptyReturn(today()));
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (d) setForm(toReturnForm(d)); }, [d]);
  const set = (p: Partial<ReturnForm>) => setForm((f) => ({ ...f, ...p }));
  const setLine = (i: number, p: Partial<ReturnLineForm>) => set({ lines: form.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const goods = useInvoiceGoods(PATH, editable ? form.invoiceId : null, form.docDate);
  const done = async (r: SalesReturn) => { qc.setQueryData(['sales-return', r.id], r); await qc.invalidateQueries({ queryKey: ['sales-returns'] }); };
  const save = useMutation({
    mutationFn: () => api<SalesReturn>(id ? `${PATH}/${id}` : PATH, { method: id ? 'PUT' : 'POST', json: { ...returnPayload(form), ...(id ? { rowVersion: d!.rowVersion } : {}) } }),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${PATH}/${r.id}`, { replace: true }); },
  });

  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who entered it cannot approve it.` : null;
  const link = (to: string, text: string) => <Link key={to} className="mr-2 underline" to={to}>{text}</Link>;

  return (
    <>
      <PageHeader title={d ? `Sales return ${d.docNo}` : 'New sales return'} description={d ? `${d.branch.name} · ${d.party.name}` : 'Goods a customer sends back against an invoice'}
        actions={d && <><DocStatusBadge status={d.status} labels={RETURN_STATUS_LABEL} /><PrintButton doc="sales-returns" id={d.id} /></>} />
      {d && <ActionBar path={PATH} d={d} available={returnActions(user, d)} labels={FLOW_ACT_LABEL} note={note} onDone={done} />}
      <div className="max-w-5xl space-y-4">
        {d && !editable && (
          <>
            <Card className="grid gap-3 text-sm sm:grid-cols-4">
              <Info label="Date">{formatDate(d.docDate)}</Info>
              <Info label="Customer">{d.party.name}</Info>
              <Info label="Invoice">{link(`/dispatch/invoices/${d.invoice.id}`, d.invoice.docNo)}</Info>
              <Info label="Reason">{RETURN_REASONS[d.returnReason]}</Info>
              <Info label="Decision">{RETURN_DECISIONS[d.decision]}</Info>
              <Info label="Value before tax">{formatINR(d.totalValue)}</Info>
              <Info label="Return GRN">{d.grns.length ? d.grns.map((g) => link(`/stores/grn/${g.id}`, g.docNo)) : '—'}</Info>
              <Info label="Outcome">
                {d.order && link(`/orders/${d.order.id}`, `Order ${d.order.docNo}`)}
                {d.creditNote && link(`/accounts/notes/${d.creditNote.id}`, `Credit note ${d.creditNote.docNo ?? '(draft)'}, ${formatINR(d.creditNote.total)}`)}
                {d.repairJobcards.map((j) => link(`/service/repairs/${j.id}`, j.docNo))}
                {!d.order && !d.creditNote && !d.repairJobcards.length && '—'}
              </Info>
              {d.customerRef && <Info label="Customer's reference">{d.customerRef}</Info>}
              {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
              <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
              <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
              {d.settledOn && <Info label="Settled">{formatDate(d.settledOn)} by {d.settledByName}</Info>}
              {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            </Card>
            <LineTable head={['#', 'Item', 'Serial no', 'Returned', 'Received', 'QC accepted', 'QC rejected', 'Value', 'Remarks']}
              rows={d.lines.map((l) => [l.seq, `${l.item.code} · ${l.item.name}`, l.serial?.serialNo ?? '—', `${Number(l.qty)} ${l.uom.code}`, l.received, l.accepted, l.rejected, formatINR(l.amount), l.remarks ?? '—'])} />
            {['AU', 'CL'].includes(d.status) && (d.status === 'AU' || !d.settleRefusal) && <SettlePanel key={d.rowVersion} d={d} onDone={done} />}
          </>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const why = returnFormError(form); setProblem(why); if (!why) save.mutate(); }}>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <InvoicePick path={PATH} value={form.invoiceId} onChange={(v) => set({ invoiceId: v, lines: [] })} current={goods.data ?? (d ? { ...d.invoice, party: d.party } : null)} />
              <Field label="Customer's reference" htmlFor="customerRef"><Input id="customerRef" maxLength={60} value={form.customerRef} onChange={(e) => set({ customerRef: e.target.value })} /></Field>
              <Field label="Reason" htmlFor="returnReason"><Select id="returnReason" value={form.returnReason} onChange={(e) => set({ returnReason: e.target.value as ReturnReason })}>{Object.entries(RETURN_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Decision" htmlFor="decision" hint="Replace and credit may change after QC"><Select id="decision" value={form.decision} onChange={(e) => set({ decision: e.target.value as ReturnDecision })}>{Object.entries(RETURN_DECISIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Remarks" htmlFor="remarks" className="sm:col-span-2"><Input id="remarks" maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
            </Card>
            <InvoiceGoodsCard goods={goods.data} loading={goods.isLoading && !!form.invoiceId} error={goods.error} used={form.lines.map((l) => l.serialId)} onAdd={(l, s) => set({ lines: [...form.lines, returnLineOf(l, s)] })} />
            <Card className="space-y-2">
              <div className="flex items-center justify-between text-sm font-medium"><span>Goods coming back</span><span>Value before tax {formatINR(returnValue(form))}</span></div>
              {form.lines.map((l, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-12">
                  <div className="text-sm sm:col-span-5">{l.label}</div>
                  <Field label="Qty" htmlFor={`qty-${i}`} className="sm:col-span-2"><Input id={`qty-${i}`} type="number" min={0} step="any" disabled={!!l.serialId} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                  <Field label="Remarks" htmlFor={`rem-${i}`} className="sm:col-span-4"><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              ))}
              {!form.lines.length && <p className="text-sm text-muted-foreground">Choose the invoice, then add its serial numbers or items.</p>}
            </Card>
            {problem && <Alert>{problem}</Alert>}
            <SaveError error={save.error} />
            <div className="flex gap-2">
              <Button type="submit" disabled={save.isPending}>{id ? 'Save changes' : 'Save draft'}</Button>
              <Button type="button" variant="ghost" onClick={() => navigate(PATH)}>Back</Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
