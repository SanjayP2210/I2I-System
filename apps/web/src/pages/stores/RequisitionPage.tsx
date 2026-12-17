import { useEffect, useState } from 'react';
import { PrintButton } from '@/components/PrintButton';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INDENT_STATUS_LABEL, requisitionActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import {
  DocRef, emptyRequisitionForm, emptyRequisitionLine, formFromRequisition, Ref, Requisition, REQUISITION_ACT_LABEL, RequisitionAct, requisitionActions, requisitionBody,
  RequisitionForm, requisitionFormProblem,
} from '../purchase/purchaseForm';
import { RequisitionStatusBadge } from '../purchase/purchaseUi';

const PATH = '/stores/requisitions';
type OrderRef = DocRef & { isActive?: boolean };

/**
 * /stores/requisitions/new and /stores/requisitions/:id: Production asks Stores for material against a production
 * order, an order or a job card (3f-1: a real job card, ?jobCardId= from the job card's New requisition). A draft is sent
 * to Stores; on an open one Stores presses Issue (a numbered draft issue that links back) and Indent asks Purchase for
 * what stock cannot cover.
 */
export default function RequisitionPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['requisition', id], queryFn: () => api<Requisition>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.requisition.create') : !!d && can(user, 'sto.requisition.edit') && !requisitionActionRefusal(d.status, 'edit');
  const [params] = useSearchParams();
  const fromCard = isNew ? params.get('jobCardId') ?? '' : '';
  const [form, setForm] = useState<RequisitionForm>({ ...emptyRequisitionForm(), jobCardId: fromCard });
  useEffect(() => { if (d) setForm(formFromRequisition(d)); }, [d]);
  const setLine = (i: number, patch: Partial<RequisitionForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const done = async (r: Requisition) => {
    qc.setQueryData(['requisition', r.id], r);
    await qc.invalidateQueries({ queryKey: ['requisition'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['indent'] });
    await qc.invalidateQueries({ queryKey: ['shortage'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = requisitionFormProblem(form);
  const save = useMutation({ mutationFn: () => api<Requisition>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: requisitionBody(form, d?.rowVersion) }), onSuccess: done });
  const branchId = user?.context.branch?.id;

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New requisition' : `Requisition ${d!.docNo}`} description="Material for a production order, an order or a job card"
        actions={d && <><RequisitionStatusBadge status={d.status} /><PrintButton doc="requisitions" id={d.id} /></>} />
      {d && <Actions d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Required by" htmlFor="requiredDate"><Input id="requiredDate" type="date" value={form.requiredDate} onChange={(e) => setForm({ ...form, requiredDate: e.target.value })} /></Field>
            <Field label="Godown" htmlFor="godownId">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} allowEmpty emptyLabel="Any" value={form.godownId}
                label={(g) => `${g.code} · ${g.name}`} current={d?.godown ?? null} onChange={(v) => setForm({ ...form, godownId: v ?? '' })} />
            </Field>
            <Field label="Production order" htmlFor="prodOrderId">
              <RefSelect<OrderRef> id="prodOrderId" endpoint="/production/orders" allowEmpty emptyLabel="None" value={form.prodOrderId} label={(o) => o.docNo}
                current={d?.prodOrder ?? null} onChange={(v) => setForm({ ...form, prodOrderId: v ?? '' })} />
            </Field>
            <Field label="Order" htmlFor="orderId" hint="Taken from the production order when one is chosen">
              <RefSelect<OrderRef> id="orderId" endpoint="/orders" searchable allowEmpty emptyLabel="None" value={form.orderId} label={(o) => o.docNo}
                current={d?.order ?? null} onChange={(v) => setForm({ ...form, orderId: v ?? '' })} />
            </Field>
            <Field label="Job card" htmlFor="jobCardId" hint="Names the production order and order itself">
              <RefSelect<DocRef> id="jobCardId" endpoint="/production/job-cards" filter={{ status: 'AU' }} searchable allowEmpty emptyLabel="None" value={form.jobCardId} label={(j) => j.docNo}
                current={d?.jobCard ?? null} onChange={(v) => setForm({ ...form, jobCardId: v ?? '' })} />
            </Field>
            {!form.jobCardId && form.jobCardNo && <Field label="Job card number (older requisition)" htmlFor="jobCardNo"><Input id="jobCardNo" maxLength={60} value={form.jobCardNo} onChange={(e) => setForm({ ...form, jobCardNo: e.target.value })} /></Field>}
            <Field label="Department" htmlFor="department"><Input id="department" maxLength={60} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-2"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            {form.lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 lg:grid-cols-[2fr_8rem_9rem_1fr_auto]">
                <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`}>
                  <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} label={(r) => `${r.code} · ${r.name}`}
                    current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                </Field>
                <Field label="Quantity" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                <Field label="Required by" htmlFor={`req-${i}`}><Input id={`req-${i}`} type="date" value={l.requiredDate} onChange={(e) => setLine(i, { requiredDate: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyRequisitionLine()] })}>Add line</Button>
          </Card>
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

function Actions({ d, onDone }: { d: Requisition; onDone: (r: Requisition) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: RequisitionAct) => api<Requisition>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(false); setReason(''); onDone(r); },
  });
  const available = requisitionActions(user, d.status);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => (a === 'cancel' ? setAsking(true) : act.mutate(a))}>{REQUISITION_ACT_LABEL[a]}</Button>)}
        {d.status === 'OP' && <span className="text-xs text-muted-foreground">Issue makes a draft issue for Stores; Indent asks Purchase for what stock cannot cover.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate('cancel'); }}>
          <Field label="Reason to cancel" htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>Cancel requisition</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ d }: { d: Requisition }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Required by">{d.requiredDate ? formatDate(d.requiredDate) : '—'}</Info>
        <Info label="Godown">{d.godown ? `${d.godown.code} · ${d.godown.name}` : 'Any'}</Info>
        <Info label="Production order">{d.prodOrder ? <Link className="underline" to={`/production/orders/${d.prodOrder.id}`}>{d.prodOrder.docNo}</Link> : '—'}</Info>
        <Info label="Order">{d.order ? <Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link> : '—'}</Info>
        <Info label="Job card">{d.jobCard ? <Link className="underline" to={`/production/job-cards/${d.jobCard.id}`}>{d.jobCard.docNo}</Link> : d.jobCardNo ?? '—'}</Info>
        <Info label="Sent by">{d.enteredByName ?? '—'}</Info>
        {d.reason && <Info label="Cancelled because">{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
        {d.indents.length > 0 && <Info label="Indents">{d.indents.map((x, i) => <span key={x.id}>{i > 0 && ', '}<Link className="underline" to={`/purchase/indents/${x.id}`}>{x.docNo}</Link> ({INDENT_STATUS_LABEL[x.status]})</span>)}</Info>}
        {d.issues.length > 0 && <Info label="Issues">{d.issues.map((x, i) => <span key={x.id}>{i > 0 && ', '}<Link className="underline" to={`/stores/issues/${x.id}`}>{x.docNo ?? 'Draft issue'}</Link>{x.status === 'DR' ? ' (draft, waiting for Stores)' : ''}</span>)}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Required by</th><th className="px-3 py-2 text-right">Asked</th><th className="px-3 py-2 text-right">Issued</th><th className="px-3 py-2 text-right">Free stock now</th></tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                <td className="px-3 py-2">{l.requiredDate ? formatDate(l.requiredDate) : '—'}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.issuedQty)}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.freeStock)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
