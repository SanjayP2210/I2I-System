import { useEffect, useState } from 'react';
import { PrintButton } from '@/components/PrintButton';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { JOB_CARD_STATUS_LABEL, JOB_CARD_TYPE_CODES, JOB_CARD_TYPES, jobCardActionRefusal, JobCardType } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { DocActions } from '../stores/DocActions';
import { hidesCost } from '../stores/openingStockForm';
import { DocStatusBadge } from '../stores/storesUi';
import { Info } from './productionUi';
import {
  EligibleProdOrder, emptyJobCardForm, emptyProcessLine, formFromJobCard, JobCard, jobCardActions, jobCardBody, JobCardForm, jobCardFormProblem, ProcessFormLine, processesBody,
  processesFromCard, processPreview,
} from './jobCardForm';

const PATH = '/production/job-cards';
interface Ref { id: string; code: string; name: string }
interface DocRef { id: string; docNo: string }

/** Process lines (labour and machine time): start, end or hours, cost per hour; the amount follows. */
function ProcessLines({ lines, onChange }: { lines: ProcessFormLine[]; onChange: (l: ProcessFormLine[]) => void }) {
  const set = (i: number, patch: Partial<ProcessFormLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-3">
      {lines.map((p, i) => {
        const v = processPreview(p);
        return (
          <div key={i} className="grid items-end gap-2 lg:grid-cols-[2fr_12rem_12rem_6rem_7rem_7rem_auto]">
            <Field label={`Process, line ${i + 1}`} htmlFor={`process-${i}`}><Input id={`process-${i}`} maxLength={200} value={p.process} onChange={(e) => set(i, { process: e.target.value })} /></Field>
            <Field label="Start" htmlFor={`start-${i}`}><Input id={`start-${i}`} type="datetime-local" value={p.startAt} onChange={(e) => set(i, { startAt: e.target.value })} /></Field>
            <Field label="End" htmlFor={`end-${i}`}><Input id={`end-${i}`} type="datetime-local" value={p.endAt} onChange={(e) => set(i, { endAt: e.target.value })} /></Field>
            <Field label="Hours" htmlFor={`hours-${i}`}><Input id={`hours-${i}`} type="number" min={0} step="0.01" disabled={!!(p.startAt && p.endAt)} value={p.startAt && p.endAt ? String(v.hours) : p.hours} onChange={(e) => set(i, { hours: e.target.value })} /></Field>
            <Field label="Cost per hour" htmlFor={`rate-${i}`}><Input id={`rate-${i}`} type="number" min={0} step="0.01" value={p.costRate} onChange={(e) => set(i, { costRate: e.target.value })} /></Field>
            <Field label="Amount" htmlFor={`amt-${i}`}><span id={`amt-${i}`} className="block py-2 text-right text-sm">{formatINR(v.amount)}</span></Field>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(lines.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        );
      })}
      <Button type="button" variant="secondary" size="sm" onClick={() => onChange([...lines, emptyProcessLine()])}>Add process</Button>
    </div>
  );
}

/**
 * /production/job-cards/new and /:id (12 Stores "Manufacturing JobCard"): the form while a draft or rejected
 * (production order, type, item, BOM, machine, godown, quantity, process lines), otherwise the record: material from
 * the order BOM with required, issued, returned and cost; process lines (recorded while authorised too); material,
 * process and overall cost in total and per unit; buttons New Requisition, Issue and Produce item.
 */
export default function JobCardPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['job-cards', id], queryFn: () => api<JobCard>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'prd.jobcard.create') : !!d && can(user, 'prd.jobcard.edit') && !jobCardActionRefusal(d.status, 'edit');
  const eligible = useQuery({ queryKey: ['job-cards', 'eligible'], queryFn: () => api<EligibleProdOrder[]>(`${PATH}/eligible`), enabled: isNew && can(user, 'prd.jobcard.create') });
  const [form, setForm] = useState<JobCardForm>(emptyJobCardForm());
  const [processes, setProcesses] = useState<ProcessFormLine[]>([]);
  const [produceQty, setProduceQty] = useState('');
  useEffect(() => { if (d) { setForm(formFromJobCard(d)); setProcesses(processesFromCard(d)); } }, [d]);
  const done = async (r: JobCard) => {
    qc.setQueryData(['job-cards', r.id], r);
    await qc.invalidateQueries({ queryKey: ['job-cards'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = jobCardFormProblem(form);
  const save = useMutation({ mutationFn: () => api<JobCard>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: jobCardBody(form, d?.rowVersion) }), onSuccess: done });
  const saveProcesses = useMutation({ mutationFn: () => api<JobCard>(`${PATH}/${id}/processes`, { method: 'PUT', json: { rowVersion: d!.rowVersion, processes: processesBody(processes) } }), onSuccess: done });
  const produce = useMutation({
    mutationFn: () => api<{ id: string }>('/stores/issue-returns/produce', { method: 'POST', json: { jobCardId: d!.id, qty: Number(produceQty) } }),
    onSuccess: (r) => navigate(`/stores/issue-returns/${r.id}`),
  });
  // Issue Return All (3f-2): draft issue returns for all the material still in WIP on this job card.
  const returnAll = useMutation({
    mutationFn: () => api<{ returns: { id: string; docNo: string }[] }>('/stores/issue-returns/return-all', { method: 'POST', json: { jobCardId: d!.id } }),
    onSuccess: (r) => navigate(r.returns.length === 1 ? `/stores/issue-returns/${r.returns[0].id}` : `/stores/issue-returns?jobCardId=${d!.id}`),
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;
  const picked = eligible.data?.find((p) => p.id === form.prodOrderId);
  const live = d?.status === 'AU';
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who submitted it cannot approve it.`
    : live ? 'Material comes from Stores on an issue; the finished item comes in on a production return (Produce item).' : null;

  return (
    <>
      <PageHeader title={isNew ? 'New job card' : `Job card ${d!.docNo}`} description={d ? `${JOB_CARD_TYPES[d.jcType]} · ${d.item.code} · ${d.branch.name}` : 'The shop-floor card for a production order'}
        actions={d && <><DocStatusBadge status={d.status} labels={JOB_CARD_STATUS_LABEL} /><PrintButton doc="job-cards" id={d.id} /></>} />
      {d && <DocActions path={PATH} d={d} available={jobCardActions(user, d)} note={note} onDone={done} />}
      {d && live && (
        <Card className="mb-4 flex flex-wrap items-end gap-2">
          {can(user, 'sto.requisition.create') && <Link to={`/stores/requisitions/new?jobCardId=${d.id}`}><Button size="sm" variant="secondary">New requisition</Button></Link>}
          {can(user, 'sto.issue.create') && <Link to={`/stores/issues/new?jobCardId=${d.id}`}><Button size="sm" variant="secondary">Issue</Button></Link>}
          {can(user, 'sto.issue_return.create') && (
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); produce.mutate(); }}>
              <Field label={`Produce item (up to ${formatNumber(d.pendingQty)})`} htmlFor="produceQty"><Input id="produceQty" type="number" min={0} step="0.0001" className="w-32" value={produceQty} onChange={(e) => setProduceQty(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={produce.isPending || !(Number(produceQty) > 0)}>Produce item</Button>
            </form>
          )}
          {can(user, 'sto.issue_return.create') && d.issues.some((x) => x.status === 'AU') && (
            <Button size="sm" variant="secondary" disabled={returnAll.isPending} onClick={() => returnAll.mutate()}>Issue Return All</Button>
          )}
          {can(user, 'qc.inspection.create') && <Link to={`/quality/daily-inspection/new?jobCardId=${d.id}`}><Button size="sm" variant="secondary">New inspection</Button></Link>}
          <SaveError error={produce.error} />
          <SaveError error={returnAll.error} />
        </Card>
      )}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Type" htmlFor="jcType">
              <Select id="jcType" value={form.jcType} onChange={(e) => setForm({ ...form, jcType: e.target.value as JobCardType, itemId: '' })}>
                {JOB_CARD_TYPE_CODES.map((t) => <option key={t} value={t}>{JOB_CARD_TYPES[t]}</option>)}
              </Select>
            </Field>
            <Field label="Production order" htmlFor="prodOrderId" hint={isNew ? 'Authorised production orders of the branch' : 'Fixed once saved'}>
              {isNew ? (
                <Select id="prodOrderId" value={form.prodOrderId} onChange={(e) => {
                  const p = eligible.data?.find((x) => x.id === e.target.value);
                  setForm({ ...form, prodOrderId: e.target.value, qty: p ? String(p.pendingQty) : form.qty });
                }}>
                  <option value="">Choose…</option>
                  {(eligible.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.docNo} · {p.item.code} · {p.order.party.name} ({formatNumber(p.pendingQty)} not on a job card)</option>)}
                </Select>
              ) : <span className="block py-2 text-sm">{d!.prodOrder.docNo}</span>}
            </Field>
            {form.jcType === 'SUB_ASSEMBLY' && (
              <Field label="Sub-assembly item" htmlFor="itemId">
                <RefSelect<Ref> id="itemId" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={form.itemId} label={(r) => `${r.code} · ${r.name}`} current={d?.item} onChange={(v) => setForm({ ...form, itemId: v ?? '' })} />
              </Field>
            )}
            {form.jcType === 'IN_HOUSE' && <Field label="Item" htmlFor="item"><span id="item" className="block py-2 text-sm">{picked ? `${picked.item.code} · ${picked.item.name}` : d ? `${d.item.code} · ${d.item.name}` : 'The production order\'s item'}</span></Field>}
            <Field label="Parent production order" htmlFor="parentProdOrderId">
              <RefSelect<DocRef> id="parentProdOrderId" endpoint="/production/orders" allowEmpty emptyLabel="None" value={form.parentProdOrderId} label={(o) => o.docNo} current={d?.parentProdOrder ?? null} onChange={(v) => setForm({ ...form, parentProdOrderId: v ?? '' })} />
            </Field>
            <Field label="BOM" htmlFor="bomId" hint="Material comes from the order BOM; else this authorised BOM">
              <RefSelect<{ id: string; name: string }> id="bomId" endpoint="/production/boms" filter={{ status: 'AU' }} allowEmpty emptyLabel="From the order BOM" value={form.bomId} label={(b) => b.name}
                current={d?.bom ?? null} onChange={(v) => setForm({ ...form, bomId: v ?? '' })} />
            </Field>
            <Field label="Machine" htmlFor="machineId">
              <RefSelect<{ id: string; model: string; name: string }> id="machineId" endpoint="/masters/machines" allowEmpty emptyLabel="None" value={form.machineId} label={(m) => `${m.model} · ${m.name}`}
                current={d?.machine ?? null} onChange={(v) => setForm({ ...form, machineId: v ?? '' })} />
            </Field>
            <Field label="Godown" htmlFor="godownId">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} allowEmpty emptyLabel="None" value={form.godownId} label={(g) => `${g.code} · ${g.name}`} current={d?.godown ?? null} onChange={(v) => setForm({ ...form, godownId: v ?? '' })} />
            </Field>
            <Field label="Quantity" htmlFor="qty"><Input id="qty" type="number" min={0} step="0.0001" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card><ProcessLines lines={form.processes} onChange={(processes) => setForm({ ...form, processes })} /></Card>
          {d?.reason && <Alert tone="info">Rejected: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && (
        <div className="mt-4 max-w-6xl space-y-4">
          <Card className="grid gap-3 text-sm sm:grid-cols-4">
            <Info label="Date">{formatDate(d.docDate)}</Info>
            <Info label="Production order"><Link className="underline" to={`/production/orders/${d.prodOrder.id}`}>{d.prodOrder.docNo}</Link></Info>
            <Info label="Order">{d.order.docNo} · {d.order.party.name}</Info>
            <Info label="Parent production order">{d.parentProdOrder?.docNo ?? '—'}</Info>
            <Info label="Item">{d.item.code}: {d.item.name}</Info>
            <Info label="BOM">{d.bom ? `${d.bom.name} R${d.bom.revision}` : 'Order BOM'}</Info>
            <Info label="Machine">{d.machine ? `${d.machine.model} · ${d.machine.name}` : '—'}</Info>
            <Info label="Godown">{d.godown?.code ?? '—'}</Info>
            <Info label="Quantity">{formatNumber(d.qty)} {d.uom.code}</Info>
            <Info label="Completed">{formatNumber(d.completedQty)}</Info>
            {!hide && <Info label="Material cost">{formatINR(d.materialAmount)} ({formatINR(d.materialPerUnit)} per unit)</Info>}
            <Info label="Process cost">{formatINR(d.processAmount)} ({formatINR(d.processPerUnit)} per unit)</Info>
            {!hide && <Info label="Total cost">{formatINR(d.totalAmount)} ({formatINR(d.costPerUnit)} per unit)</Info>}
            <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
            <Info label="Authorised by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            {d.requisitions.length > 0 && <Info label="Requisitions">{d.requisitions.map((x) => <Link key={x.id} className="mr-2 underline" to={`/stores/requisitions/${x.id}`}>{x.docNo}</Link>)}</Info>}
            {d.issues.length > 0 && <Info label="Issues">{d.issues.map((x) => <Link key={x.id} className="mr-2 underline" to={`/stores/issues/${x.id}`}>{x.docNo}</Link>)}</Info>}
            {d.returns.length > 0 && <Info label="Returns">{d.returns.map((x) => <Link key={x.id} className="mr-2 underline" to={`/stores/issue-returns/${x.id}`}>{x.docNo}</Link>)}</Info>}
          </Card>
          {!!d.inspections?.length && (
            <Alert>
              <div className="font-medium">Failed inspections on this job card</div>
              {d.inspections.map((x) => (
                <div key={x.id} className="text-sm">
                  <Link className="underline" to={`/quality/daily-inspection/${x.id}`}>{x.docNo}</Link> · {formatDate(x.docDate)} · {x.lines.map((l) => `${l.parameter} ${l.value ?? ''}${l.specification ? ` (spec ${l.specification})` : ''}`).join('; ')}
                </div>
              ))}
            </Alert>
          )}
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Material</th><th className="px-3 py-2 text-right">Per unit</th><th className="px-3 py-2 text-right">Required</th><th className="px-3 py-2 text-right">Issued</th>
                  <th className="px-3 py-2 text-right">Returned</th><th className="px-3 py-2 text-right">Still to issue</th>{!hide && <><th className="px-3 py-2 text-right">Cost rate</th><th className="px-3 py-2 text-right">Cost amount</th></>}</tr>
              </thead>
              <tbody>
                {d.materials.map((m) => (
                  <tr key={m.id} className="border-t border-border">
                    <td className="px-3 py-2">{m.seq}</td>
                    <td className="px-3 py-2">{m.item.code}: {m.item.name}{m.origin === 'ISSUE' && <span className="block text-xs text-muted-foreground">Issued without a BOM line</span>}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(m.qtyPer)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(m.requiredQty)} {m.uom.code}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(m.issuedQty)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(m.returnedQty)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(m.pendingQty)}</td>
                    {!hide && <><td className="px-3 py-2 text-right">{formatINR(m.costRate)}</td><td className="px-3 py-2 text-right">{formatINR(m.costAmount)}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {!editable && (
            <Card className="space-y-3">
              <p className="text-sm font-medium">Process (labour and machine time)</p>
              {live && can(user, 'prd.jobcard.edit') ? (
                <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); saveProcesses.mutate(); }}>
                  <ProcessLines lines={processes} onChange={setProcesses} />
                  <SaveError error={saveProcesses.error} />
                  <Button type="submit" size="sm" disabled={saveProcesses.isPending}>Save process times</Button>
                </form>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1">Process</th><th>Start</th><th>End</th><th className="text-right">Hours</th><th className="text-right">Cost per hour</th><th className="text-right">Amount</th></tr></thead>
                  <tbody>
                    {d.processes.map((p) => (
                      <tr key={p.id} className="border-t border-border">
                        <td className="py-1">{p.process}</td><td>{p.startAt ? formatDateTime(p.startAt) : '—'}</td><td>{p.endAt ? formatDateTime(p.endAt) : '—'}</td>
                        <td className="text-right">{formatNumber(p.hours)}</td><td className="text-right">{formatINR(p.costRate)}</td><td className="text-right">{formatINR(p.amount)}</td>
                      </tr>
                    ))}
                    {!d.processes.length && <tr><td colSpan={6} className="py-2 text-muted-foreground">No process lines.</td></tr>}
                  </tbody>
                </table>
              )}
            </Card>
          )}
        </div>
      )}
    </>
  );
}
