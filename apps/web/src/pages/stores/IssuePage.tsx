import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ISSUE_STATUS_LABEL, issueActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from './openingStockForm';
import { DocActions } from './DocActions';
import {
  DocRef, emptyIssueForm, emptyIssueLine, formFromIssue, Issue, issueActions, issueBody, IssueForm, issueFormProblem, lineFromPending, linesFromJobCard, PendingRequisitionRow,
} from './issueForm';
import { DocStatusBadge, Ref } from './storesUi';

const PATH = '/stores/issues';
interface JobCardLite { id: string; docNo: string; godownId: string | null; materials: { id: string; itemId: string; pendingQty: number; item: Ref }[] }

/**
 * /stores/issues/new and /:id (12 Stores "Issue Entry"): the form while a draft or rejected (godown, what it is for,
 * issue to, lines with requested, usable stock and issue quantity; Pending Requisition pulls open requisition lines in;
 * ?jobCardId= starts from a job card's material still to issue), otherwise the record with its actions and returns.
 */
export default function IssuePage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['issues', id], queryFn: () => api<Issue>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.issue.create') : !!d && can(user, 'sto.issue.edit') && !issueActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<IssueForm>(emptyIssueForm());
  const [pending, setPending] = useState<PendingRequisitionRow[] | null>(null);
  useEffect(() => { if (d) setForm(formFromIssue(d)); }, [d]);
  const fromCard = params.get('jobCardId');
  useEffect(() => {
    if (!isNew || !fromCard) return;
    void api<JobCardLite>(`/production/job-cards/${fromCard}`).then((jc) => setForm((f) => ({ ...f, jobCardId: jc.id, godownId: jc.godownId ?? f.godownId, lines: linesFromJobCard(jc.materials).length ? linesFromJobCard(jc.materials) : f.lines })));
  }, [isNew, fromCard]);
  const setLine = (i: number, patch: Partial<IssueForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const done = async (r: Issue) => {
    qc.setQueryData(['issues', r.id], r);
    await qc.invalidateQueries({ queryKey: ['issues'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    for (const k of ['stock-statement', 'requisition', 'job-cards', 'wip']) await qc.invalidateQueries({ queryKey: [k] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = issueFormProblem(form);
  const save = useMutation({ mutationFn: () => api<Issue>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: issueBody(form, d?.rowVersion) }), onSuccess: done });
  const loadPending = useMutation({
    mutationFn: () => api<Page<PendingRequisitionRow>>(`${PATH}/pending-requisitions?pageSize=100${form.requisitionId ? `&requisitionId=${form.requisitionId}` : form.jobCardId ? `&jobCardId=${form.jobCardId}` : ''}${d ? `&issueId=${d.id}` : ''}`),
    onSuccess: (p) => setPending(p.items),
  });
  const take = (rows: PendingRequisitionRow[]) => {
    if (!rows.length) return;
    const r0 = rows[0];
    setForm((f) => ({
      ...f, requisitionId: r0.requisitionId, jobCardId: f.jobCardId || r0.jobCardId || '', prodOrderId: f.prodOrderId || r0.prodOrderId || '', godownId: f.godownId || r0.godownId || '',
      department: f.department || r0.department || '', lines: [...f.lines.filter((l) => l.itemId), ...rows.filter((r) => r.requisitionId === r0.requisitionId).map(lineFromPending)],
    }));
    setPending(null);
  };

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who submitted it cannot approve it. Approval posts the stock out of the godown.`
    : d?.status === 'AU' ? 'Unused material comes back on an issue return.' : null;

  return (
    <>
      <PageHeader title={isNew ? 'New issue to production' : `Issue ${d!.docNo ?? '(not saved yet)'}`} description={d ? `${d.voucherType?.name ?? 'Issue for production'} · ${d.branch.name}` : 'Material out of a godown to production'}
        actions={d && <><DocStatusBadge status={d.status} labels={ISSUE_STATUS_LABEL} /><PrintButton doc="issues" id={d.id} /></>} />
      {d && <DocActions path={PATH} d={d} available={issueActions(user, d)} note={note} onDone={done} />}
      {d?.status === 'AU' && can(user, 'sto.issue_return.create') && d.lines.some((l) => l.returnable > 0) && (
        <div className="mb-4"><Link to={`/stores/issue-returns/new?issueId=${d.id}`}><Button size="sm" variant="secondary">Return unused material</Button></Link></div>
      )}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="From godown" htmlFor="godownId">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} value={form.godownId} label={(g) => `${g.code} · ${g.name}`} current={d?.godown ?? null} onChange={(v) => setForm({ ...form, godownId: v ?? '' })} />
            </Field>
            <Field label="Issue to" htmlFor="issueTo" hint="Person or line on the shop floor"><Input id="issueTo" maxLength={200} value={form.issueTo} onChange={(e) => setForm({ ...form, issueTo: e.target.value })} /></Field>
            <Field label="Job card" htmlFor="jobCardId">
              <RefSelect<DocRef> id="jobCardId" endpoint="/production/job-cards" filter={{ status: 'AU' }} searchable allowEmpty emptyLabel="None" value={form.jobCardId} label={(j) => j.docNo}
                current={d?.jobCard ?? null} onChange={(v) => setForm({ ...form, jobCardId: v ?? '' })} />
            </Field>
            <Field label="Production order" htmlFor="prodOrderId" hint="Taken from the job card or requisition when one is chosen">
              <RefSelect<DocRef> id="prodOrderId" endpoint="/production/orders" filter={{ status: 'AU' }} allowEmpty emptyLabel="None" value={form.prodOrderId} label={(o) => o.docNo}
                current={d?.prodOrder ?? null} onChange={(v) => setForm({ ...form, prodOrderId: v ?? '' })} />
            </Field>
            <Field label="Requisition" htmlFor="requisition">
              <div className="flex items-center gap-2">
                <span className="text-sm">{form.requisitionId ? (d?.requisition?.id === form.requisitionId ? d.requisition.docNo : 'From Pending Requisition') : 'None'}</span>
                <Button type="button" size="sm" variant="secondary" disabled={loadPending.isPending} onClick={() => loadPending.mutate()}>Pending Requisition</Button>
              </div>
            </Field>
            <Field label="Department" htmlFor="department"><Input id="department" maxLength={100} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} /></Field>
            <Field label="Serial IDs" htmlFor="serialNos" className="sm:col-span-2"><Input id="serialNos" maxLength={1000} value={form.serialNos} onChange={(e) => setForm({ ...form, serialNos: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <SaveError error={loadPending.error} />
          {pending && (
            <Card className="space-y-2">
              <p className="text-sm font-medium">Open requisition lines still to issue</p>
              {!pending.length && <p className="text-sm text-muted-foreground">Nothing is waiting to be issued.</p>}
              {pending.length > 0 && (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1">Requisition</th><th>Item</th><th className="text-right">Pending</th><th className="text-right">Usable stock</th><th /></tr></thead>
                  <tbody>
                    {pending.map((r) => (
                      <tr key={r.requisitionLineId} className="border-t border-border">
                        <td className="py-1 font-mono text-xs">{r.requisitionNo}</td><td>{r.itemCode} · {r.itemName}</td>
                        <td className="text-right">{formatNumber(r.pending)} {r.uom ?? ''}</td><td className="text-right">{formatNumber(r.usable)}</td>
                        <td className="text-right"><Button type="button" size="sm" variant="ghost" onClick={() => take(pending.filter((x) => x.requisitionId === r.requisitionId))}>Take this requisition</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setPending(null)}>Close</Button>
            </Card>
          )}
          <Card className="space-y-3">
            <p className="text-xs text-muted-foreground">Only fresh stock outside rejected-stock locations is issued; QC hold and rejected stock never go to production. Requested quantity comes from the requisition or job card.</p>
            {form.lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 lg:grid-cols-[2fr_1fr_7rem_7rem_2fr_auto]">
                <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`}>
                  {l.requisitionLineId || l.jobCardLineId ? <span className="block py-2 text-sm">{l.label}</span> : (
                    <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} value={l.itemId} searchable label={(r) => `${r.code} · ${r.name}`}
                      current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                  )}
                </Field>
                <Field label="Location" htmlFor={`location-${i}`}>
                  <RefSelect<Ref> id={`location-${i}`} endpoint="/masters/locations" filter={{ godownId: form.godownId || undefined }} value={l.locationId} allowEmpty emptyLabel="Whole godown"
                    label={(x) => `${x.code} · ${x.name}`} current={d?.lines.find((x) => x.locationId === l.locationId)?.location ?? null} onChange={(v) => setLine(i, { locationId: v ?? '' })} />
                </Field>
                <Field label="Requested" htmlFor={`req-${i}`}><Input id={`req-${i}`} type="number" min={0} step="0.0001" value={l.requestedQty} readOnly={!!(l.requisitionLineId || l.jobCardLineId)} onChange={(e) => setLine(i, { requestedQty: e.target.value })} /></Field>
                <Field label="Issue qty" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyIssueLine()] })}>Add line</Button>
          </Card>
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
            <Info label="Godown">{d.godown?.code ?? '—'}</Info>
            <Info label="Requisition">{d.requisition ? <Link className="underline" to={`/stores/requisitions/${d.requisition.id}`}>{d.requisition.docNo}</Link> : '—'}</Info>
            <Info label="Job card">{d.jobCard ? <Link className="underline" to={`/production/job-cards/${d.jobCard.id}`}>{d.jobCard.docNo}</Link> : '—'}</Info>
            <Info label="Production order">{d.prodOrder ? <Link className="underline" to={`/production/orders/${d.prodOrder.id}`}>{d.prodOrder.docNo}</Link> : '—'}</Info>
            <Info label="Order">{d.order ? `${d.order.docNo} · ${d.order.party.name}` : '—'}</Info>
            <Info label="Issue to">{d.issueTo ?? '—'}</Info>
            {!hide && <Info label="Value at cost">{formatINR(d.totalValue)}</Info>}
            <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
            <Info label="Authorised by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.serialNos && <Info label="Serial IDs">{d.serialNos}</Info>}
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            {d.returns.length > 0 && <Info label="Returns">{d.returns.map((r) => <Link key={r.id} className="mr-2 underline" to={`/stores/issue-returns/${r.id}`}>{r.docNo}</Link>)}</Info>}
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Stock type</th><th className="px-3 py-2 text-right">Requested</th>
                  <th className="px-3 py-2 text-right">Stock when saved</th><th className="px-3 py-2 text-right">Issued</th><th className="px-3 py-2 text-right">Returned</th>{!hide && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Value</th></>}</tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="px-3 py-2">{l.seq}</td>
                    <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                    <td className="px-3 py-2">{l.location?.code ?? 'Whole godown'}</td>
                    <td className="px-3 py-2">Fresh</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.requestedQty)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.stockQty)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.returnedQty)}</td>
                    {!hide && <><td className="px-3 py-2 text-right">{formatINR(l.rate)}</td><td className="px-3 py-2 text-right">{formatINR(l.value)}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}
