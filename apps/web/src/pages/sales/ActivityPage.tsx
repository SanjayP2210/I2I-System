import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACTIVITY_KINDS, ACTIVITY_STATUS_LABEL, ActivityKind, INQUIRY_SOURCES, InquirySource, SERVICE_NATURES, SERVICE_TYPES, ServiceNature, ServiceType, VISIT_TYPES, VisitType } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { Activity, ActivityForm, activityFormError, ActivityLineForm, activityPayload, activityRights, emptyActivity, emptyActivityLine, ServiceHandoff, toActivityForm } from './activityForm';

type Ref = { id: string; code: string; name: string };
type UserRef = { id: string; fullName: string };
const today = () => new Date().toISOString().slice(0, 10);

/** Hand-offs, closing and cancelling of an active inquiry or visit. */
function ActionsPanel({ d, kind, onDone }: { d: Activity; kind: ActivityKind; onDone: (r: Activity) => void }) {
  const { user } = useAuth();
  const { path, docType, label } = ACTIVITY_KINDS[kind];
  const may = activityRights(user, docType, d);
  const waiting = d.lines.filter((l) => l.serviceRequired && !l.serviceRequest);
  const [service, setService] = useState<ServiceHandoff>({ lineId: waiting[0]?.id ?? '', serviceById: null, serviceType: 'CHARGEABLE', serviceNature: 'BREAKDOWN', complaint: d.introRemarks ?? '' });
  const [closeRemarks, setCloseRemarks] = useState('');
  const [reason, setReason] = useState('');
  const act = useMutation({ mutationFn: (a: { path: string; body?: object }) => api<Activity>(`${path}/${d.id}/${a.path}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...a.body } }), onSuccess: onDone });
  if (!Object.values(may).some(Boolean) && !(d.status === 'OP' && !d.party)) return null;
  return (
    <Card className="space-y-4">
      {!d.party && d.status === 'OP' && (d.toQuote || d.toService) ? <Alert tone="info">Add this prospect to Party Master and choose it here, then the quotation or service request can be made.</Alert> : null}
      {may.quote && <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: 'quotation' })}>Make quotation ({d.toQuote} product{d.toQuote === 1 ? '' : 's'})</Button>}
      {may.service && (
        <div className="grid items-end gap-3 sm:grid-cols-4">
          <Field label="Service asked for" htmlFor="serviceLine"><Select id="serviceLine" value={service.lineId} onChange={(e) => setService({ ...service, lineId: e.target.value })}>{waiting.map((l) => <option key={l.id} value={l.id}>{l.item.code} · {l.item.name}</option>)}</Select></Field>
          <Field label="Service by" htmlFor="serviceById"><RefSelect<UserRef> id="serviceById" endpoint={`${path}/people`} value={service.serviceById} onChange={(v) => setService({ ...service, serviceById: v })} label={(x) => x.fullName} /></Field>
          <Field label="Service type" htmlFor="serviceType"><Select id="serviceType" value={service.serviceType} onChange={(e) => setService({ ...service, serviceType: e.target.value as ServiceType })}>{Object.entries(SERVICE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Type of service" htmlFor="serviceNature"><Select id="serviceNature" value={service.serviceNature} onChange={(e) => setService({ ...service, serviceNature: e.target.value as ServiceNature })}>{Object.entries(SERVICE_NATURES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Complaint" htmlFor="complaint" className="sm:col-span-3"><Input id="complaint" maxLength={2000} value={service.complaint} onChange={(e) => setService({ ...service, complaint: e.target.value })} /></Field>
          <Button size="sm" disabled={act.isPending || !service.serviceById || !service.complaint.trim()} onClick={() => act.mutate({ path: 'service-request', body: service })}>Make service request</Button>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {may.close && (
          <>
            <Field label="Closing remarks" htmlFor="closeRemarks" className="min-w-72 flex-1"><Input id="closeRemarks" maxLength={2000} value={closeRemarks} onChange={(e) => setCloseRemarks(e.target.value)} /></Field>
            <Button size="sm" variant="secondary" disabled={act.isPending || !closeRemarks.trim()} onClick={() => act.mutate({ path: 'close', body: { closeRemarks } })}>Close {label.toLowerCase()}</Button>
          </>
        )}
        {may.cancel && (
          <>
            <Field label="Reason to cancel" htmlFor="cancelReason" className="min-w-56"><Input id="cancelReason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <Button size="sm" variant="ghost" disabled={act.isPending || !reason.trim()} onClick={() => act.mutate({ path: 'cancel', body: { reason } })}>Cancel {label.toLowerCase()}</Button>
          </>
        )}
      </div>
      <SaveError error={act.error} />
    </Card>
  );
}

/**
 * /sales/inquiries/:id and /sales/visits/:id (and /new; 12 Sales 2.1, 2.2): the customer or prospect, the contact, the
 * products talked about with Quotation required and Service required, the outcome and the next action. The form stays
 * open while it is active; the hand-offs sit above it.
 */
export default function ActivityPage({ kind }: { kind: ActivityKind }) {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { path, docType, label } = ACTIVITY_KINDS[kind];
  const inquiry = kind === 'INQUIRY';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['sales-activity', id], queryFn: () => api<Activity>(`${path}/${id}`), enabled: !!id });
  const d = doc.data;
  const inquiryId = id || inquiry ? null : params.get('inquiryId');
  const from = useQuery({ queryKey: ['sales-activity', inquiryId], queryFn: () => api<Activity>(`/sales/inquiries/${inquiryId}`), enabled: !!inquiryId });
  const editable = !id ? can(user, `${docType}.create`) : !!d && activityRights(user, docType, d).edit;
  const [form, setForm] = useState<ActivityForm>(() => emptyActivity(today()));
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (d) setForm(toActivityForm(d)); }, [d]);
  useEffect(() => { if (from.data) setForm(emptyActivity(today(), from.data)); }, [from.data]);
  const set = (p: Partial<ActivityForm>) => setForm((f) => ({ ...f, ...p }));
  const setLine = (i: number, p: Partial<ActivityLineForm>) => set({ lines: form.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const done = async (r: Activity) => { qc.setQueryData(['sales-activity', r.id], r); await qc.invalidateQueries({ queryKey: [inquiry ? 'inquiries' : 'visit-reports'] }); };
  const save = useMutation({
    mutationFn: () => api<Activity>(id ? `${path}/${id}` : path, { method: id ? 'PUT' : 'POST', json: { ...activityPayload(kind, form), ...(id ? { rowVersion: d!.rowVersion } : {}) } }),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${path}/${r.id}`, { replace: true }); },
  });
  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const handed = form.lines.some((l) => l.quotation || l.serviceRequest);
  const text = (k: 'contactPerson' | 'contactPhone' | 'contactEmail', l: string, max: number) => <Field label={l} htmlFor={k}><Input id={k} type={k === 'contactEmail' ? 'email' : 'text'} maxLength={max} disabled={!editable} value={form[k]} onChange={(e) => set({ [k]: e.target.value })} /></Field>;

  return (
    <>
      <PageHeader title={d ? `${label} ${d.docNo}` : `New ${label.toLowerCase()}`} description={d ? `${d.branch?.name} · ${d.party?.name ?? `${d.prospectName} (prospect)`} · ${d.owner.fullName}` : inquiry ? 'A lead: who asked, what for, and the next action' : 'A visit, its outcome and the next action'}
        actions={d && <DocStatusBadge status={d.status} labels={ACTIVITY_STATUS_LABEL} />} />
      <div className="max-w-5xl space-y-4">
        {d && <ActionsPanel key={d.rowVersion} d={d} kind={kind} onDone={done} />}
        {d && (
          <Card className="grid gap-3 text-sm sm:grid-cols-4">
            <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
            {inquiry && <Info label="Visits">{d.visits?.length ? d.visits.map((v) => <Link key={v.id} className="mr-2 underline" to={`/sales/visits/${v.id}`}>{v.docNo}</Link>) : '—'}{can(user, 'sal.visit.create') && d.status === 'OP' && <Link className="underline" to={`/sales/visits/new?inquiryId=${d.id}`}>Report a visit</Link>}</Info>}
            {d.inquiry && <Info label="Inquiry"><Link className="underline" to={`/sales/inquiries/${d.inquiry.id}`}>{d.inquiry.docNo}</Link></Info>}
            {d.closedOn && <Info label="Closed">{formatDate(d.closedOn)} by {d.closedByName}: {d.closeRemarks}</Info>}
            {d.reason && <Info label="Cancelled because">{d.reason}</Info>}
          </Card>
        )}
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const why = activityFormError(form); setProblem(why); if (!why) save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-4">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required disabled={!editable} value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
            {inquiry ? (
              <Field label="How it came" htmlFor="source"><Select id="source" disabled={!editable} value={form.source} onChange={(e) => set({ source: e.target.value as InquirySource })}>{Object.entries(INQUIRY_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            ) : (
              <Field label="Visit type" htmlFor="visitType"><Select id="visitType" disabled={!editable} value={form.visitType} onChange={(e) => set({ visitType: e.target.value as VisitType })}>{Object.entries(VISIT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            )}
            <Field label={inquiry ? 'Owner' : 'Visit by'} htmlFor="ownerId"><RefSelect<UserRef> id="ownerId" endpoint={`${path}/people`} allowEmpty emptyLabel="Me" disabled={!editable} value={form.ownerId} onChange={(v) => set({ ownerId: v })} label={(x) => x.fullName} current={d?.owner ?? null} /></Field>
            {inquiry && form.source === 'EXHIBITION' && <Field label="Exhibition" htmlFor="exhibition"><Input id="exhibition" maxLength={200} disabled={!editable} value={form.exhibition} onChange={(e) => set({ exhibition: e.target.value })} /></Field>}
            <label className="flex items-center gap-2 self-end pb-2 text-sm"><Checkbox checked={form.prospect} disabled={!editable || handed} onChange={(e) => set({ prospect: e.target.checked })} /> Not in Party Master yet</label>
            {form.prospect
              ? <Field label="Prospect" htmlFor="prospectName" className="sm:col-span-2"><Input id="prospectName" maxLength={200} disabled={!editable} value={form.prospectName} onChange={(e) => set({ prospectName: e.target.value })} /></Field>
              : <Field label="Customer" htmlFor="partyId" className="sm:col-span-2"><RefSelect<Ref> id="partyId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable disabled={!editable || handed} value={form.partyId} onChange={(v) => set({ partyId: v })} label={(p) => `${p.code} · ${p.name}`} current={d?.party ?? from.data?.party ?? null} /></Field>}
            {text('contactPerson', 'Contact person', 100)}{text('contactPhone', 'Contact no', 30)}{text('contactEmail', 'Email', 200)}
            <Field label="Address" htmlFor="address" className="sm:col-span-3"><Input id="address" maxLength={500} disabled={!editable} value={form.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <Field label="Team" htmlFor="team" hint="Users who go along"><RefSelect<UserRef> id="team" endpoint={`${path}/people`} allowEmpty emptyLabel="Add a team member" disabled={!editable} value={null} onChange={(v) => v && !form.teamIds.includes(v) && set({ teamIds: [...form.teamIds, v] })} label={(x) => x.fullName} /></Field>
            {form.teamIds.length > 0 && <div className="flex flex-wrap items-end gap-1 sm:col-span-3">{form.teamIds.map((t) => <Button key={t} type="button" size="sm" variant="ghost" disabled={!editable} onClick={() => set({ teamIds: form.teamIds.filter((x) => x !== t) })}>{d?.team?.find((m) => m.userId === t)?.fullName ?? 'Member'} ✕</Button>)}</div>}
            <Field label="Introduction" htmlFor="introRemarks" className="sm:col-span-4"><Textarea id="introRemarks" rows={2} maxLength={2000} disabled={!editable} value={form.introRemarks} onChange={(e) => set({ introRemarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-2">
            <div className="text-sm font-medium">Products</div>
            {form.lines.map((l, i) => (
              <div key={l.id ?? i} className="grid items-end gap-2 sm:grid-cols-12">
                <Field label="Product" htmlFor={`item-${i}`} className="sm:col-span-4"><RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable disabled={!editable || !!l.quotation || !!l.serviceRequest} value={l.itemId} onChange={(v, row) => setLine(i, { itemId: v, item: row ?? null })} label={(x) => `${x.code} · ${x.name}`} current={l.item} /></Field>
                <Field label="Qty" htmlFor={`qty-${i}`} className="sm:col-span-1"><Input id={`qty-${i}`} type="number" min={0} step="any" disabled={!editable} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`} className="sm:col-span-3"><Input id={`rem-${i}`} maxLength={500} disabled={!editable} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <div className="space-y-1 pb-1 text-xs sm:col-span-3">
                  <label className="flex items-center gap-2"><Checkbox aria-label={`Quotation required for product ${i + 1}`} checked={l.quotationRequired} disabled={!editable || !!l.quotation} onChange={(e) => setLine(i, { quotationRequired: e.target.checked })} /> Quotation required {l.quotation && <Link className="underline" to={`/sales/quotations/${l.quotation.id}`}>{l.quotation.docNo}</Link>}</label>
                  <label className="flex items-center gap-2"><Checkbox aria-label={`Service required for product ${i + 1}`} checked={l.serviceRequired} disabled={!editable || !!l.serviceRequest} onChange={(e) => setLine(i, { serviceRequired: e.target.checked })} /> Service required {l.serviceRequest && <Link className="underline" to={`/service/requests/${l.serviceRequest.id}`}>{l.serviceRequest.docNo}</Link>}</label>
                </div>
                {editable && !l.quotation && !l.serviceRequest && <Button type="button" variant="ghost" size="sm" onClick={() => set({ lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>}
              </div>
            ))}
            {editable && <Button type="button" variant="secondary" size="sm" onClick={() => set({ lines: [...form.lines, emptyActivityLine()] })}>Add product</Button>}
          </Card>
          <Card className="grid gap-3 sm:grid-cols-4">
            <Field label="Conclusion" htmlFor="conclusion" className="sm:col-span-4"><Textarea id="conclusion" rows={2} maxLength={2000} disabled={!editable} value={form.conclusion} onChange={(e) => set({ conclusion: e.target.value })} /></Field>
            <Field label="Next action" htmlFor="nextAction" className="sm:col-span-2"><Input id="nextAction" maxLength={500} disabled={!editable} value={form.nextAction} onChange={(e) => set({ nextAction: e.target.value })} /></Field>
            <Field label="Next action on" htmlFor="nextActionOn" hint="Shows in My work from this date"><Input id="nextActionOn" type="date" disabled={!editable} value={form.nextActionOn} onChange={(e) => set({ nextActionOn: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks"><Input id="remarks" maxLength={2000} disabled={!editable} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
          </Card>
          {problem && <Alert>{problem}</Alert>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            {editable && <Button type="submit" disabled={save.isPending}>{id ? 'Save changes' : `Save ${label.toLowerCase()}`}</Button>}
            <Button type="button" variant="ghost" onClick={() => navigate(path)}>Back</Button>
          </div>
        </form>
      </div>
    </>
  );
}
