import { useEffect, useState } from 'react';
import { PrintButton } from '@/components/PrintButton';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INDENT_DEPARTMENT_CODES, INDENT_DEPARTMENTS, INDENT_REASON_ACTIONS, IndentDepartment, indentActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from '../stores/openingStockForm';
import {
  DocRef, emptyIndentForm, emptyIndentLine, formFromIndent, Indent, INDENT_ACT_LABEL, IndentAct, indentActions, indentBody, IndentForm, indentFormProblem, Ref,
} from './purchaseForm';
import { IndentStatusBadge, SourceBadge } from './purchaseUi';

const PATH = '/purchase/indents';
type OrderRef = DocRef & { isActive?: boolean };

/**
 * /purchase/indents/new and /purchase/indents/:id: the form while a draft or rejected, otherwise the record with its
 * actions. A new indent from this page is manual: Production indents customised parts only (a part Design added or
 * changed in the order BOM, or a new part code made here), with a reason and the order. Indents raised from the
 * shortage list keep their source; the server refuses any quantity the shortage list does not still lack.
 */
export default function IndentPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const canNewPart = can(user, 'mst.item.create');
  const doc = useQuery({ queryKey: ['indent', id], queryFn: () => api<Indent>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'pur.indent.create') : !!d && can(user, 'pur.indent.edit') && !indentActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<IndentForm>(emptyIndentForm());
  useEffect(() => { if (d) setForm(formFromIndent(d)); }, [d]);
  const setLine = (i: number, patch: Partial<IndentForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const done = async (r: Indent) => {
    qc.setQueryData(['indent', r.id], r);
    await qc.invalidateQueries({ queryKey: ['indent'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['shortage'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = indentFormProblem(form);
  const save = useMutation({ mutationFn: () => api<Indent>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: indentBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New manual indent' : `Indent ${d!.docNo}${d!.revision ? ` (revision ${d!.revision})` : ''}`}
        description={d ? `${d.branch.name} · ${INDENT_DEPARTMENTS[d.department as IndentDepartment] ?? d.department}` : 'Customised parts of an order, indented by hand with a reason'}
        actions={d && <><IndentStatusBadge status={d.status} /><PrintButton doc="indents" id={d.id} /></>} />
      {d && <Actions d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Department" htmlFor="department">
              <Select id="department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
                {INDENT_DEPARTMENT_CODES.map((k) => <option key={k} value={k}>{INDENT_DEPARTMENTS[k]}</option>)}
              </Select>
            </Field>
            <Field label="Machine details" htmlFor="machineDetails"><Input id="machineDetails" maxLength={500} value={form.machineDetails} onChange={(e) => setForm({ ...form, machineDetails: e.target.value })} /></Field>
            <Field label="Order" htmlFor="orderId" hint="Manual indents are for one order's customised parts">
              <RefSelect<OrderRef> id="orderId" endpoint="/orders" searchable allowEmpty emptyLabel="None (stock)" value={form.orderId} label={(o) => o.docNo}
                current={d?.order ?? null} onChange={(v) => setForm({ ...form, orderId: v ?? '', prodOrderId: '' })} />
            </Field>
            <Field label="Production order" htmlFor="prodOrderId">
              <RefSelect<OrderRef> id="prodOrderId" endpoint="/production/orders" filter={form.orderId ? { orderId: form.orderId } : undefined} allowEmpty emptyLabel="None" value={form.prodOrderId}
                label={(o) => o.docNo} current={d?.prodOrder ?? null} onChange={(v) => setForm({ ...form, prodOrderId: v ?? '' })} />
            </Field>
            <Field label="Reason for a manual indent" htmlFor="manualReason" hint="Required when a line is manual">
              <Input id="manualReason" maxLength={500} value={form.manualReason} onChange={(e) => setForm({ ...form, manualReason: e.target.value })} />
            </Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            {form.lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 border-b border-border pb-3 lg:grid-cols-[2fr_7rem_9rem_1fr_auto]">
                {l.newPart ? (
                  <div className="grid gap-2 sm:grid-cols-[2fr_1fr_5rem_5rem_7rem]">
                    <Field label={`New part name, line ${i + 1}`} htmlFor={`newName-${i}`}><Input id={`newName-${i}`} maxLength={200} value={l.newName} onChange={(e) => setLine(i, { newName: e.target.value })} /></Field>
                    <Field label="Unit" htmlFor={`newUom-${i}`}>
                      <RefSelect<Ref> id={`newUom-${i}`} endpoint="/masters/uoms" value={l.newUomId} label={(u) => u.code} onChange={(v) => setLine(i, { newUomId: v ?? '' })} />
                    </Field>
                    <Field label="Group" htmlFor={`newGroup-${i}`}><Input id={`newGroup-${i}`} maxLength={10} value={l.newGroup} onChange={(e) => setLine(i, { newGroup: e.target.value })} /></Field>
                    <Field label="Type" htmlFor={`newType-${i}`}><Input id={`newType-${i}`} maxLength={10} value={l.newType} onChange={(e) => setLine(i, { newType: e.target.value })} /></Field>
                    <Field label="Part code" htmlFor={`newCode-${i}`} hint="Blank: the company rule"><Input id={`newCode-${i}`} maxLength={40} value={l.newCode} onChange={(e) => setLine(i, { newCode: e.target.value })} /></Field>
                  </div>
                ) : (
                  <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`} hint={l.source !== 'MANUAL' ? undefined : 'A part added or changed in the order BOM'}>
                    <div className="flex items-center gap-2">
                      {l.source !== 'MANUAL' && <SourceBadge source={l.source} />}
                      <div className="flex-1">
                        <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} label={(r) => `${r.code} · ${r.name}`}
                          disabled={l.source !== 'MANUAL'} current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                      </div>
                    </div>
                  </Field>
                )}
                <Field label="Quantity" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                <Field label="Required by" htmlFor={`req-${i}`}><Input id={`req-${i}`} type="date" value={l.requiredDate} onChange={(e) => setLine(i, { requiredDate: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <div className="flex flex-col gap-1">
                  {l.source === 'MANUAL' && canNewPart && (
                    <label className="flex items-center gap-1 text-xs"><Checkbox checked={l.newPart} onChange={(e) => setLine(i, { newPart: e.target.checked, itemId: '' })} /> New part code</label>
                  )}
                  <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyIndentLine()] })}>Add manual line</Button>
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
      {d && <Record d={d} hide={hide} />}
    </>
  );
}

function Actions({ d, onDone }: { d: Indent; onDone: (r: Indent) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<IndentAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: IndentAct) => api<Indent>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = indentActions(user, d.status);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => ((INDENT_REASON_ACTIONS as readonly string[]).includes(a) ? setAsking(a) : act.mutate(a))}>{INDENT_ACT_LABEL[a]}</Button>)}
        {d.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{d.approvalStep ? ` (step ${d.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
        {d.status === 'AU' && <span className="text-xs text-muted-foreground">Authorised: Purchase works from it. Revise to change it (the number stays).</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{INDENT_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ d, hide }: { d: Indent; hide: boolean }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Order">{d.order ? <Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link> : 'None (stock)'}{d.order && <span className="block text-xs text-muted-foreground">{d.order.party.name}</span>}</Info>
        <Info label="Production order">{d.prodOrder ? <Link className="underline" to={`/production/orders/${d.prodOrder.id}`}>{d.prodOrder.docNo}</Link> : '—'}</Info>
        {d.requisition && <Info label="Requisition"><Link className="underline" to={`/stores/requisitions/${d.requisition.id}`}>{d.requisition.docNo}</Link></Info>}
        <Info label="Machine details">{d.machineDetails ?? '—'}</Info>
        <Info label="Total quantity">{formatNumber(d.totalQty)}</Info>
        {!hide && <Info label="Value at purchase rates">{formatINR(d.totalValue)}</Info>}
        <Info label="Raised by">{d.createdByName ?? '—'}</Info>
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Authorised by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
        {d.manualReason && <Info label="Reason for the manual indent">{d.manualReason}</Info>}
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Source</th><th className="px-3 py-2">Required by</th>
              <th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">On PO</th><th className="px-3 py-2 text-right">Stock</th><th className="px-3 py-2 text-right">Min / max</th>
              {!hide && <th className="px-3 py-2 text-right">Rate</th>}
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">
                  {l.item.code}: {l.item.name}{l.newPart && <span className="ml-1 text-xs text-muted-foreground">(new part code{l.item.approvalStatus !== 'APPROVED' ? ', waiting for approval' : ''})</span>}
                  {l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}
                </td>
                <td className="px-3 py-2"><SourceBadge source={l.source} /></td>
                <td className="px-3 py-2">{l.requiredDate ? formatDate(l.requiredDate) : '—'}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.poQty)}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.stockQty)}</td>
                <td className="px-3 py-2 text-right">{Number(l.minQty) || Number(l.maxQty) ? `${formatNumber(l.minQty)} / ${formatNumber(l.maxQty)}` : '—'}</td>
                {!hide && <td className="px-3 py-2 text-right">{formatINR(l.rate)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {!!d.revisions?.length && (
        <Card className="text-sm">
          <h2 className="mb-2 font-medium">Earlier revisions</h2>
          <ul className="space-y-1">{d.revisions.map((r) => <li key={r.revision}>Revision {r.revision}: total quantity {formatNumber(r.totalQty)}, revised {formatDateTime(r.at)}</li>)}</ul>
        </Card>
      )}
    </div>
  );
}
