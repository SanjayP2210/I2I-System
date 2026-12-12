import { useEffect, useState, Fragment } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ISSUE_STATUS_LABEL, issueActionRefusal, RETURN_KIND_CODES, RETURN_KINDS, RETURN_PURPOSES, ReturnKind, ReturnPurpose } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from './openingStockForm';
import { DocActions } from './DocActions';
import { DocRef, emptyReturnForm, emptyReturnLine, formFromReturn, Issue, IssueReturn, linesFromIssue, returnActions, returnBody, ReturnForm, returnFormProblem } from './issueForm';
import { DocStatusBadge, Ref } from './storesUi';

const PATH = '/stores/issue-returns';

/**
 * /stores/issue-returns/new and /:id: an issue return (IR: unused material against a posted issue, line by line within
 * what is still out; ?issueId= starts from an issue) or a production return (PR: the finished item or scrap from a
 * job card or production order). Approval posts the stock in through the voucher type; the record shows the result.
 */
export default function IssueReturnPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['issue-returns', id], queryFn: () => api<IssueReturn>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.issue_return.create') : !!d && can(user, 'sto.issue_return.edit') && !issueActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<ReturnForm>(emptyReturnForm());
  useEffect(() => { if (d) setForm(formFromReturn(d)); }, [d]);
  const fromIssue = params.get('issueId');
  const pickIssue = async (issueId: string) => {
    const i = await api<Issue>(`/stores/issues/${issueId}`);
    setForm((f) => ({ ...f, kind: 'IR', issueId: i.id, godownId: i.godownId ?? '', lines: linesFromIssue(i.lines) }));
  };
  useEffect(() => { if (isNew && fromIssue) void pickIssue(fromIssue); }, [isNew, fromIssue]);
  const setLine = (i: number, patch: Partial<ReturnForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const done = async (r: IssueReturn) => {
    qc.setQueryData(['issue-returns', r.id], r);
    await qc.invalidateQueries({ queryKey: ['issue-returns'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    for (const k of ['stock-statement', 'issues', 'job-cards', 'wip']) await qc.invalidateQueries({ queryKey: [k] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = returnFormProblem(form);
  const save = useMutation({ mutationFn: () => api<IssueReturn>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: returnBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who submitted it cannot approve it. Approval posts the stock in.`
    : d?.status === 'AU' && d.kind === 'PR' ? 'The finished item counts as produced on the job card and as progress on the production order.' : null;

  return (
    <>
      <PageHeader title={isNew ? 'New return from production' : `${d!.kind === 'IR' ? 'Issue return' : 'Production return'} ${d!.docNo}`} description={d ? `${d.voucherType.name} · ${d.branch.name}` : RETURN_KINDS[form.kind]}
        actions={d && <DocStatusBadge status={d.status} labels={ISSUE_STATUS_LABEL} />} />
      {d && <DocActions path={PATH} d={d} available={returnActions(user, d)} note={note} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Kind" htmlFor="kind" hint={isNew ? 'Each kind has its own number series' : 'Fixed once saved'}>
              <Select id="kind" disabled={!isNew} value={form.kind} onChange={(e) => setForm(emptyReturnForm(e.target.value as ReturnKind, form.docDate))}>
                {RETURN_KIND_CODES.map((k) => <option key={k} value={k}>{RETURN_KINDS[k]}</option>)}
              </Select>
            </Field>
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            {form.kind === 'IR' ? (
              <Field label="Against issue" htmlFor="issueId">
                <RefSelect<DocRef> id="issueId" endpoint="/stores/issues" filter={{ status: 'AU' }} searchable value={form.issueId} label={(x) => x.docNo} current={d?.issue ?? null}
                  onChange={(v) => (v ? void pickIssue(v) : setForm({ ...form, issueId: '' }))} />
              </Field>
            ) : (
              <Field label="Job card" htmlFor="jobCardId">
                <RefSelect<DocRef> id="jobCardId" endpoint="/production/job-cards" filter={{ status: 'AU' }} searchable allowEmpty emptyLabel="None" value={form.jobCardId} label={(x) => x.docNo}
                  current={d?.jobCard ?? null} onChange={(v) => setForm({ ...form, jobCardId: v ?? '' })} />
              </Field>
            )}
            {form.kind === 'PR' && !form.jobCardId && (
              <Field label="Production order" htmlFor="prodOrderId">
                <RefSelect<DocRef> id="prodOrderId" endpoint="/production/orders" filter={{ status: 'AU' }} allowEmpty emptyLabel="None" value={form.prodOrderId} label={(x) => x.docNo}
                  current={d?.prodOrder ?? null} onChange={(v) => setForm({ ...form, prodOrderId: v ?? '' })} />
              </Field>
            )}
            <Field label="Into godown" htmlFor="godownId" hint="The issue's or job card's godown when left empty">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} allowEmpty emptyLabel="Default" value={form.godownId} label={(g) => `${g.code} · ${g.name}`} current={d?.godown ?? null} onChange={(v) => setForm({ ...form, godownId: v ?? '' })} />
            </Field>
            <Field label="Return from" htmlFor="returnFrom"><Input id="returnFrom" maxLength={200} value={form.returnFrom} onChange={(e) => setForm({ ...form, returnFrom: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            {form.kind === 'IR' && !form.lines.some((l) => l.issueLineId) && <p className="text-sm text-muted-foreground">Choose a posted issue: its lines with material still out appear here.</p>}
            {form.lines.map((l, i) => (
              <Fragment key={i}>
              <div className="grid items-end gap-2 lg:grid-cols-[9rem_2fr_1fr_7rem_7rem_2fr_auto]">
                <Field label="What" htmlFor={`purpose-${i}`}>
                  <Select id={`purpose-${i}`} disabled={form.kind === 'IR'} value={l.purpose} onChange={(e) => setLine(i, { purpose: e.target.value as ReturnPurpose, itemId: '' })}>
                    {(form.kind === 'IR' ? ['MATERIAL'] : ['FINISHED', 'SCRAP']).map((p) => <option key={p} value={p}>{RETURN_PURPOSES[p as ReturnPurpose]}</option>)}
                  </Select>
                </Field>
                <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`}>
                  {l.purpose === 'SCRAP' ? (
                    <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} label={(r) => `${r.code} · ${r.name}`}
                      current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                  ) : <span className="block py-2 text-sm">{l.label ?? (l.purpose === 'FINISHED' ? 'The job card\'s item' : '—')}</span>}
                </Field>
                <Field label="Location" htmlFor={`location-${i}`}>
                  <RefSelect<Ref> id={`location-${i}`} endpoint="/masters/locations" filter={{ godownId: form.godownId || undefined }} value={l.locationId} allowEmpty emptyLabel="Whole godown"
                    label={(x) => `${x.code} · ${x.name}`} current={d?.lines.find((x) => x.locationId === l.locationId)?.location ?? null} onChange={(v) => setLine(i, { locationId: v ?? '' })} />
                </Field>
                <Field label={l.max !== undefined ? `Qty (max ${formatNumber(l.max)})` : 'Quantity'} htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                {l.purpose === 'SCRAP' && !hide ? <Field label="Rate" htmlFor={`rate-${i}`}><Input id={`rate-${i}`} type="number" min={0} step="0.01" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field> : <span />}
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
              {l.purpose === 'SCRAP' && (
                <div className="grid items-end gap-2 pl-4 lg:grid-cols-[2fr_1fr_3fr]">
                  <Field label="Scrap of material (leaves Stock in WIP)" htmlFor={`scrapOf-${i}`}>
                    <RefSelect<Ref> id={`scrapOf-${i}`} endpoint="/masters/items" searchable allowEmpty emptyLabel="Not from a material" value={l.scrapOfItemId} label={(r) => `${r.code} · ${r.name}`} onChange={(v) => setLine(i, { scrapOfItemId: v ?? '' })} />
                  </Field>
                  {l.scrapOfItemId ? <Field label="Material scrapped" htmlFor={`scrapOfQty-${i}`}><Input id={`scrapOfQty-${i}`} type="number" min={0} step="0.0001" placeholder="Scrap quantity" value={l.scrapOfQty ?? ''} onChange={(e) => setLine(i, { scrapOfQty: e.target.value })} /></Field> : <span />}
                  <span className="pb-2 text-xs text-muted-foreground">Name the material the scrap came from (issued to this job card or production order) so it leaves Stock in WIP.</span>
                </div>
              )}
              </Fragment>
            ))}
            {form.kind === 'PR' && <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyReturnLine('SCRAP')] })}>Add scrap line</Button>}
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
            <Info label="Into godown">{d.godown.code}</Info>
            <Info label="Issue">{d.issue ? <Link className="underline" to={`/stores/issues/${d.issue.id}`}>{d.issue.docNo}</Link> : '—'}</Info>
            <Info label="Job card">{d.jobCard ? <Link className="underline" to={`/production/job-cards/${d.jobCard.id}`}>{d.jobCard.docNo}</Link> : '—'}</Info>
            <Info label="Production order">{d.prodOrder ? <Link className="underline" to={`/production/orders/${d.prodOrder.id}`}>{d.prodOrder.docNo}</Link> : '—'}</Info>
            <Info label="Return from">{d.returnFrom ?? '—'}</Info>
            {!hide && <Info label="Value">{formatINR(d.totalValue)}</Info>}
            <Info label="Authorised by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">What</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Location</th><th className="px-3 py-2 text-right">Qty</th>{!hide && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Value</th></>}</tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="px-3 py-2">{l.seq}</td><td className="px-3 py-2">{RETURN_PURPOSES[l.purpose]}</td>
                    <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                    <td className="px-3 py-2">{l.location?.code ?? 'Whole godown'}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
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
