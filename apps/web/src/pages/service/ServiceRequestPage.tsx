import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  serviceBillRefusal, SERVICE_NATURES, SERVICE_REQUEST_STATUS_LABEL, SERVICE_TYPES, ServiceNature, serviceRequestActionRefusal, ServiceType, VISIT_STATUSES, VisitStatus, WarrantyStatus,
} from '@erp/shared';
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
import { WarrantyBadge } from './WarrantyRegister';
import {
  canWorkVisits, emptyServiceRequest, emptyVisit, formCharges, SerialMatch, SERVICE_ACT_LABEL, serviceActions, serviceFormError, servicePayload, ServiceRequest,
  ServiceRequestForm, toServiceForm, VisitForm, visitsError,
} from './serviceForm';

const API = '/service/requests';
const PATH = '/service/requests';
type Ref = { id: string; code: string; name: string };
type UserRef = { id: string; fullName: string };
const today = () => new Date().toISOString().slice(0, 10);

/** The Services grid: visit dates, remarks and status. */
function VisitsEditor({ visits, onChange, from }: { visits: VisitForm[]; onChange: (v: VisitForm[]) => void; from: string }) {
  const set = (i: number, p: Partial<VisitForm>) => onChange(visits.map((v, j) => (j === i ? { ...v, ...p } : v)));
  return (
    <div className="space-y-2">
      {visits.map((v, i) => (
        <div key={i} className="grid items-end gap-2 sm:grid-cols-12">
          <Field label="From" htmlFor={`vfrom-${i}`} className="sm:col-span-2"><Input id={`vfrom-${i}`} type="date" value={v.fromDate} onChange={(e) => set(i, { fromDate: e.target.value })} /></Field>
          <Field label="To" htmlFor={`vto-${i}`} className="sm:col-span-2"><Input id={`vto-${i}`} type="date" value={v.toDate} onChange={(e) => set(i, { toDate: e.target.value })} /></Field>
          <Field label="Remarks" htmlFor={`vrem-${i}`} className="sm:col-span-5"><Input id={`vrem-${i}`} maxLength={500} value={v.remarks} onChange={(e) => set(i, { remarks: e.target.value })} /></Field>
          <Field label="Status" htmlFor={`vstatus-${i}`} className="sm:col-span-2">
            <Select id={`vstatus-${i}`} value={v.status} onChange={(e) => set(i, { status: e.target.value as VisitStatus })}>{Object.entries(VISIT_STATUSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          </Field>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(visits.filter((_, j) => j !== i))}>Remove</Button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" onClick={() => onChange([...visits, emptyVisit(from)])}>Add visit</Button>
    </div>
  );
}

/**
 * /service/requests/new and /:id: a customer's call about a machine (12 Sales 5.2). Find the machine by its serial
 * number (product, customer, invoice and warranty on the request date) or choose the product; service type, type of
 * service, complaint, engineer and team, charges and visits. The form while draft or rejected; the record with
 * Submit, Approve and assign (another user than the entry user), Reject and Cancel; while assigned, the engineer's
 * visits and Close. Full page, no pop-ups.
 */
export default function ServiceRequestPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['service-request', id], queryFn: () => api<ServiceRequest>(`${API}/${id}`), enabled: !!id });
  const d = doc.data;
  const editable = !id ? can(user, 'ser.service_request.create') : !!d && can(user, 'ser.service_request.edit') && !serviceRequestActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<ServiceRequestForm>(() => emptyServiceRequest(today()));
  const [problem, setProblem] = useState<string | null>(null);
  const [matches, setMatches] = useState<SerialMatch[] | null>(null);
  const [warranty, setWarranty] = useState<WarrantyStatus | null>(null);
  const [visits, setVisits] = useState<VisitForm[]>([]);
  const [closing, setClosing] = useState({ closingRemarks: '', closedOn: today() });
  useEffect(() => { if (d) { setForm(toServiceForm(d)); setVisits(toServiceForm(d).visits); setWarranty(d.warrantyStatus); } }, [d]);
  const set = (p: Partial<ServiceRequestForm>) => setForm((f) => ({ ...f, ...p }));
  const done = async (r: ServiceRequest) => { qc.setQueryData(['service-request', r.id], r); await qc.invalidateQueries({ queryKey: ['service-requests'] }); };

  const lookup = useMutation({
    mutationFn: () => api<{ items: SerialMatch[] }>(`${API}/serial-lookup?serialNo=${encodeURIComponent(form.serialNo)}&on=${form.docDate}`),
    onSuccess: (r) => setMatches(r.items),
  });
  const pick = (m: SerialMatch) => {
    set({ serialId: m.id, serialNo: m.serialNo, partyId: m.party.id, itemId: m.item.id, invoiceId: m.invoice?.id ?? null });
    setWarranty(m.warranty);
    setMatches(null);
  };
  const save = useMutation({
    mutationFn: () => (id ? api<ServiceRequest>(`${API}/${id}`, { method: 'PUT', json: { ...servicePayload(form), rowVersion: d!.rowVersion } }) : api<ServiceRequest>(API, { method: 'POST', json: servicePayload(form) })),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${PATH}/${r.id}`, { replace: true }); },
  });
  const saveVisits = useMutation({
    mutationFn: () => api<ServiceRequest>(`${API}/${id}/visits`, { method: 'PUT', json: { rowVersion: d!.rowVersion, visits: servicePayload({ ...form, visits }).visits } }),
    onSuccess: done,
  });
  const close = useMutation({
    mutationFn: () => api<ServiceRequest>(`${API}/${id}/close`, { method: 'POST', json: { rowVersion: d!.rowVersion, ...closing } }),
    onSuccess: done,
  });
  const [billItem, setBillItem] = useState<string | null>(null);
  const bill = useMutation({ mutationFn: () => api<ServiceRequest>(`${API}/${id}/bill`, { method: 'POST', json: { rowVersion: d!.rowVersion, itemId: billItem } }), onSuccess: done });
  const submit = () => { const why = serviceFormError(form); setProblem(why); if (!why) save.mutate(); };

  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who entered it cannot approve it.` : null;
  const working = !!d && canWorkVisits(user, d);
  const free = form.serviceType === 'NON_CHARGEABLE';

  return (
    <>
      <PageHeader title={d ? `Service request ${d.docNo}` : 'New service request'} description={d ? `${d.branch.name} · ${d.party.name}` : 'A customer\'s call about a machine'}
        actions={d && <><DocStatusBadge status={d.status} labels={SERVICE_REQUEST_STATUS_LABEL} /><PrintButton doc="service-requests" id={d.id} /></>} />
      {d && <ActionBar path={API} d={d} available={serviceActions(user, d)} labels={SERVICE_ACT_LABEL} note={note} onDone={done} />}
      <div className="max-w-5xl space-y-4">
        {d && !editable && (
          <Card className="grid gap-3 text-sm sm:grid-cols-4">
            <Info label="Date">{formatDate(d.docDate)}</Info>
            <Info label="Customer">{d.party.name}</Info>
            <Info label="Product">{d.item.code} · {d.item.name}</Info>
            <Info label="Serial no">{d.serial?.serialNo ?? '—'}</Info>
            <Info label="Invoice">{d.invoice ? <Link className="underline" to={`/dispatch/invoices/${d.invoice.id}`}>{d.invoice.docNo}</Link> : '—'}</Info>
            <Info label="Warranty on the request date"><WarrantyBadge status={d.warrantyStatus} />{d.warrantyEnd ? ` to ${formatDate(d.warrantyEnd)}` : ''}</Info>
            <Info label="Service type">{SERVICE_TYPES[d.serviceType]} · {SERVICE_NATURES[d.serviceNature]}</Info>
            <Info label="Complaint by">{[d.complaintBy, d.complaintMobile].filter(Boolean).join(', ') || '—'}</Info>
            <Info label="Complaint">{d.complaint}</Info>
            <Info label="Service by">{d.serviceByName ?? '—'}{d.team.length ? ` with ${d.team.map((x) => x.fullName).join(', ')}` : ''}</Info>
            <Info label="Request by">{d.requestByName ?? '—'}</Info>
            <Info label="Charges">Estimated {formatINR(d.estimatedCharges)}; on visits recorded {formatINR(d.actualCharges)}</Info>
            <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
            <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
            {d.closedOn && <Info label="Closed">{formatDate(d.closedOn)} by {d.closedByName ?? '—'}: {d.closingRemarks}</Info>}
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
          </Card>
        )}
        {d && ['AS', 'CL'].includes(d.status) && d.invoice && can(user, 'ser.free_replacement.create') && (
          <Link to={`/service/free-replacements/new?serviceRequestId=${d.id}`}><Button variant="secondary" size="sm">Request free replacement</Button></Link>
        )}
        {d && ['AS', 'CL'].includes(d.status) && can(user, 'ser.repair_jobcard.create') && (
          <Link className="ml-2" to={`/service/repairs/new?serviceRequestId=${d.id}`}><Button variant="secondary" size="sm">Make repair job card</Button></Link>
        )}
        {d?.order && <Card className="text-sm">Charges billed by order <Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link></Card>}
        {d && can(user, 'ser.service_request.edit') && !serviceBillRefusal({ status: d.status, serviceType: d.serviceType, charges: d.actualCharges, order: d.order }) && (
          <Card className="flex flex-wrap items-end gap-3">
            <Field label={`Bill the charges ${formatINR(d.actualCharges)} under`} htmlFor="billItem" className="min-w-72" hint="A service item with a SAC code">
              <RefSelect<Ref> id="billItem" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={billItem} onChange={setBillItem} label={(i) => `${i.code} · ${i.name}`} />
            </Field>
            <Button size="sm" disabled={!billItem || bill.isPending} onClick={() => bill.mutate()}>Make service order</Button>
            <SaveError error={bill.error} />
          </Card>
        )}
        {d && !editable && !working && d.visits.length > 0 && (
          <Card className="p-0">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">#</th><th className="p-2">From</th><th className="p-2">To</th><th className="p-2">Remarks</th><th className="p-2">Status</th></tr></thead>
              <tbody>{d.visits.map((v) => (
                <tr key={v.seq} className="border-b last:border-0"><td className="p-2">{v.seq}</td><td className="p-2">{formatDate(v.fromDate)}</td><td className="p-2">{formatDate(v.toDate)}</td>
                  <td className="p-2">{v.remarks ?? '—'}</td><td className="p-2">{VISIT_STATUSES[v.status]}</td></tr>
              ))}</tbody>
            </table>
          </Card>
        )}
        {d && working && (
          <>
            <Card className="space-y-3">
              <div className="text-sm font-medium">Visits</div>
              <VisitsEditor visits={visits} onChange={setVisits} from={d.docDate.slice(0, 10)} />
              <SaveError error={saveVisits.error} />
              <Button size="sm" disabled={saveVisits.isPending} onClick={() => { const why = visitsError(visits, d.docDate.slice(0, 10)); setProblem(why); if (!why) saveVisits.mutate(); }}>Save visits</Button>
            </Card>
            <Card className="space-y-3">
              <div className="text-sm font-medium">Close the request</div>
              <div className="grid gap-2 sm:grid-cols-4">
                <Field label="Closing date" htmlFor="closedOn"><Input id="closedOn" type="date" value={closing.closedOn} onChange={(e) => setClosing({ ...closing, closedOn: e.target.value })} /></Field>
                <Field label="Closing remarks" htmlFor="closingRemarks" className="sm:col-span-3"><Textarea id="closingRemarks" rows={2} maxLength={2000} value={closing.closingRemarks} onChange={(e) => setClosing({ ...closing, closingRemarks: e.target.value })} /></Field>
              </div>
              <SaveError error={close.error} />
              <Button size="sm" disabled={close.isPending || !closing.closingRemarks.trim()} onClick={() => close.mutate()}>Close request</Button>
            </Card>
          </>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Card className="space-y-3">
              <div className="text-sm font-medium">Machine</div>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Serial no" htmlFor="serialNo" className="min-w-64"><Input id="serialNo" maxLength={60} value={form.serialNo} onChange={(e) => set({ serialNo: e.target.value, serialId: null })} /></Field>
                <Button type="button" variant="secondary" size="sm" disabled={!form.serialNo.trim() || lookup.isPending} onClick={() => lookup.mutate()}>Find machine</Button>
                {form.serialId && warranty && <WarrantyBadge status={warranty} />}
              </div>
              <SaveError error={lookup.error} />
              {matches && !matches.length && <Alert tone="info">No machine with this serial number on an issued invoice. Choose the product below.</Alert>}
              {matches?.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center gap-3 rounded border p-2 text-sm">
                  <span className="font-mono text-xs">{m.serialNo}</span><span>{m.item.code} · {m.item.name}</span><span>{m.party.name}</span>
                  <span>{m.invoice ? `${m.invoice.docNo}, ${formatDate(m.invoice.docDate)}` : '—'}</span><WarrantyBadge status={m.warranty} />
                  {m.history.length > 0 && <span className="text-xs text-muted-foreground">{m.history.length} earlier request(s), last {m.history[0].docNo}</span>}
                  <Button type="button" size="sm" onClick={() => pick(m)}>Use this machine</Button>
                </div>
              ))}
            </Card>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <Field label="Customer" htmlFor="partyId" className="sm:col-span-2">
                <RefSelect<Ref> id="partyId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable disabled={!!form.serialId} value={form.partyId} onChange={(v) => set({ partyId: v })} label={(p) => `${p.code} · ${p.name}`} current={d?.party ?? null} />
              </Field>
              {!form.serialId && (
                <Field label="Product" htmlFor="itemId"><RefSelect<Ref> id="itemId" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={form.itemId} onChange={(v) => set({ itemId: v })} label={(i) => `${i.code} · ${i.name}`} current={d?.item ?? null} /></Field>
              )}
              <Field label="Service type" htmlFor="serviceType"><Select id="serviceType" value={form.serviceType} onChange={(e) => set({ serviceType: e.target.value as ServiceType })}>{Object.entries(SERVICE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Type of service" htmlFor="serviceNature"><Select id="serviceNature" value={form.serviceNature} onChange={(e) => set({ serviceNature: e.target.value as ServiceNature })}>{Object.entries(SERVICE_NATURES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Service by" htmlFor="serviceById"><RefSelect<UserRef> id="serviceById" endpoint={`${API}/engineers`} value={form.serviceById} onChange={(v) => set({ serviceById: v })} label={(x) => x.fullName} /></Field>
              <Field label="Request by" htmlFor="requestById"><RefSelect<UserRef> id="requestById" endpoint={`${API}/engineers`} allowEmpty emptyLabel="Me" value={form.requestById} onChange={(v) => set({ requestById: v })} label={(x) => x.fullName} /></Field>
              <Field label="Complaint by" htmlFor="complaintBy"><Input id="complaintBy" maxLength={200} value={form.complaintBy} onChange={(e) => set({ complaintBy: e.target.value })} /></Field>
              <Field label="Mobile no" htmlFor="complaintMobile"><Input id="complaintMobile" maxLength={20} value={form.complaintMobile} onChange={(e) => set({ complaintMobile: e.target.value })} /></Field>
              <Field label="Complaint" htmlFor="complaint" className="sm:col-span-4"><Textarea id="complaint" rows={2} maxLength={2000} value={form.complaint} onChange={(e) => set({ complaint: e.target.value })} /></Field>
              {!free && (['perDayCharges', 'lumpSum', 'travelCharges', 'boardingCharges'] as const).map((k) => (
                <Field key={k} label={{ perDayCharges: 'Per day charges (₹)', lumpSum: 'Lump sum (₹)', travelCharges: 'Travel (₹)', boardingCharges: 'Boarding (₹)' }[k]} htmlFor={k}>
                  <Input id={k} type="number" min={0} step="0.01" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} />
                </Field>
              ))}
              <Field label="Team" htmlFor="team" className="sm:col-span-2" hint="Users who go with the engineer">
                <RefSelect<UserRef> id="team" endpoint={`${API}/engineers`} allowEmpty emptyLabel="Add a team member" value={null} onChange={(v) => v && !form.teamIds.includes(v) && set({ teamIds: [...form.teamIds, v] })} label={(x) => x.fullName} />
              </Field>
              {form.teamIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
                  {form.teamIds.map((t) => <Button key={t} type="button" size="sm" variant="ghost" onClick={() => set({ teamIds: form.teamIds.filter((x) => x !== t) })}>{d?.team.find((m) => m.userId === t)?.fullName ?? 'Member'} ✕</Button>)}
                </div>
              )}
              <Field label="Remarks" htmlFor="remarks" className="sm:col-span-4"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
            </Card>
            <Card className="space-y-2">
              <div className="flex items-center justify-between text-sm font-medium"><span>Visits</span>{!free && <span>Estimated charges {formatINR(formCharges(form))}</span>}</div>
              <VisitsEditor visits={form.visits} onChange={(v) => set({ visits: v })} from={form.docDate} />
            </Card>
            {problem && <Alert>{problem}</Alert>}
            <SaveError error={save.error} />
            <div className="flex gap-2">
              <Button type="submit" disabled={save.isPending}>{id ? 'Save changes' : 'Save draft'}</Button>
              <Button type="button" variant="ghost" onClick={() => navigate(PATH)}>Back</Button>
            </div>
          </form>
        )}
        {problem && !editable && <Alert>{problem}</Alert>}
      </div>
    </>
  );
}
