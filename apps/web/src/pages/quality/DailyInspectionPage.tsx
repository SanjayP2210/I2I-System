import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INSPECTION_RESULTS, INSPECTION_SHIFTS, INSPECTION_STATUS_LABEL, INSPECTION_SUBJECTS, inspectionActionRefusal, InspectionSubject } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { ActionBar } from './ActionBar';
import { emptyInspection, emptyLine, Inspection, INSPECTION_ACT_LABEL, inspectionActions, InspectionForm, inspectionFormError, InspectionLineForm, inspectionPayload, toForm } from './inspectionForm';

const API = '/quality/daily-inspections';
const PATH = '/quality/daily-inspection';
type Ref = { id: string; code: string; name: string };

/**
 * /quality/daily-inspection/new (?jobCardId=) and /:id: a day's inspection of an item, process or machine, with the
 * shift, inspector, parameter results (pass or fail with the value measured), remarks and the job card or production
 * order it was made for. The form while draft or rejected; the record with Submit, Approve (another user than the
 * inspector and the entry user), Reject and Cancel otherwise. Full page, no pop-ups.
 */
export default function DailyInspectionPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['daily-inspection', id], queryFn: () => api<Inspection>(`${API}/${id}`), enabled: !!id });
  const d = doc.data;
  const editable = !id ? can(user, 'qc.inspection.create') : !!d && can(user, 'qc.inspection.edit') && !inspectionActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<InspectionForm>(() => emptyInspection(new Date().toISOString().slice(0, 10), params.get('jobCardId')));
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (d) setForm(toForm(d)); }, [d]);
  const set = (p: Partial<InspectionForm>) => setForm((f) => ({ ...f, ...p }));
  const setLine = (i: number, p: Partial<InspectionLineForm>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }));
  const done = async (r: Inspection) => {
    qc.setQueryData(['daily-inspection', r.id], r);
    for (const k of ['daily-inspections', 'job-card']) await qc.invalidateQueries({ queryKey: [k] });
  };
  const save = useMutation({
    mutationFn: () => (id ? api<Inspection>(`${API}/${id}`, { method: 'PUT', json: { ...inspectionPayload(form), rowVersion: d!.rowVersion } }) : api<Inspection>(API, { method: 'POST', json: inspectionPayload(form) })),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${PATH}/${r.id}`, { replace: true }); },
  });
  const submit = () => { const why = inspectionFormError(form); setProblem(why); if (!why) save.mutate(); };

  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the inspector and the person who entered it cannot approve it.` : null;

  return (
    <>
      <PageHeader title={d ? `Daily inspection ${d.docNo}` : 'New daily inspection'} description={d ? `${d.branch.name} · ${INSPECTION_RESULTS[d.result]}${d.failedCount ? `, ${d.failedCount} parameter(s) failed` : ''}` : 'Inspection of an item, a process or a machine'}
        actions={d && <DocStatusBadge status={d.status} labels={INSPECTION_STATUS_LABEL} />} />
      {d && <ActionBar path={API} d={d} available={inspectionActions(user, d)} labels={INSPECTION_ACT_LABEL} note={note} onDone={done} />}
      <div className="max-w-5xl space-y-4">
        {d && !editable && (
          <Card className="grid gap-3 text-sm sm:grid-cols-4">
            <Info label="Date and shift">{formatDate(d.docDate)} · {INSPECTION_SHIFTS[d.shift as keyof typeof INSPECTION_SHIFTS] ?? d.shift}</Info>
            <Info label={INSPECTION_SUBJECTS[d.subject]}>{d.item ? `${d.item.code} · ${d.item.name}` : d.machine ? `${d.machine.model} · ${d.machine.name}` : d.process}</Info>
            <Info label="For">{d.jobCard ? <Link className="underline" to={`/production/job-cards/${d.jobCard.id}`}>{d.jobCard.docNo}</Link> : d.prodOrder ? <Link className="underline" to={`/production/orders/${d.prodOrder.id}`}>{d.prodOrder.docNo}</Link> : '—'}</Info>
            <Info label="Quantity inspected">{Number(d.qty) ? formatNumber(d.qty) : '—'}</Info>
            <Info label="Inspector">{d.inspectorName ?? '—'}</Info>
            <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
            <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
          </Card>
        )}
        {d && !editable && (
          <Card className="p-0">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Parameter</th><th className="p-2">Specification</th><th className="p-2">Value</th><th className="p-2">Result</th><th className="p-2">Remarks</th></tr></thead>
              <tbody>{d.lines.map((l, i) => (
                <tr key={i} className="border-b last:border-0"><td className="p-2">{l.parameter}</td><td className="p-2">{l.specification ?? '—'}</td><td className="p-2">{l.value ?? '—'}</td>
                  <td className={`p-2 ${l.result === 'FAIL' ? 'font-medium text-destructive' : ''}`}>{INSPECTION_RESULTS[l.result]}</td><td className="p-2">{l.remarks ?? '—'}</td></tr>
              ))}</tbody>
            </table>
          </Card>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <Field label="Shift" htmlFor="shift"><Select id="shift" value={form.shift} onChange={(e) => set({ shift: e.target.value })}>{Object.entries(INSPECTION_SHIFTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Inspect" htmlFor="subject"><Select id="subject" value={form.subject} onChange={(e) => set({ subject: e.target.value as InspectionSubject })}>{Object.entries(INSPECTION_SUBJECTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              {form.subject === 'ITEM' && <Field label="Item" htmlFor="itemId"><RefSelect<Ref> id="itemId" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={form.itemId} onChange={(v) => set({ itemId: v })} label={(i) => `${i.code} · ${i.name}`} /></Field>}
              {form.subject === 'PROCESS' && <Field label="Process" htmlFor="process"><Input id="process" maxLength={200} value={form.process} onChange={(e) => set({ process: e.target.value })} /></Field>}
              {form.subject === 'MACHINE' && <Field label="Machine" htmlFor="machineId"><RefSelect<{ id: string; model: string; name: string }> id="machineId" endpoint="/masters/machines" value={form.machineId} onChange={(v) => set({ machineId: v })} label={(m) => `${m.model} · ${m.name}`} /></Field>}
              <Field label="Job card" htmlFor="jobCardId"><RefSelect<{ id: string; docNo: string }> id="jobCardId" endpoint="/production/job-cards" searchable allowEmpty emptyLabel="None" value={form.jobCardId} onChange={(v) => set({ jobCardId: v })} label={(j) => j.docNo} /></Field>
              {!form.jobCardId && <Field label="Production order" htmlFor="prodOrderId"><RefSelect<{ id: string; docNo: string }> id="prodOrderId" endpoint="/production/orders" searchable allowEmpty emptyLabel="None" value={form.prodOrderId} onChange={(v) => set({ prodOrderId: v })} label={(p) => p.docNo} /></Field>}
              {can(user, 'sys.user.view') && <Field label="Inspector" htmlFor="inspectorId"><RefSelect<{ id: string; fullName: string }> id="inspectorId" endpoint="/users" allowEmpty emptyLabel="Me" value={form.inspectorId} onChange={(v) => set({ inspectorId: v })} label={(x) => x.fullName} /></Field>}
              <Field label="Quantity inspected" htmlFor="qty"><Input id="qty" type="number" min={0} step="any" value={form.qty} onChange={(e) => set({ qty: e.target.value })} /></Field>
              <Field label="Remarks" htmlFor="remarks" className="sm:col-span-4"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
            </Card>
            <Card className="space-y-2">
              <div className="text-sm font-medium">Parameters</div>
              {form.lines.map((l, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-12">
                  <Field label="Parameter" htmlFor={`param-${i}`} className="sm:col-span-3"><Input id={`param-${i}`} maxLength={200} value={l.parameter} onChange={(e) => setLine(i, { parameter: e.target.value })} /></Field>
                  <Field label="Specification" htmlFor={`spec-${i}`} className="sm:col-span-2"><Input id={`spec-${i}`} maxLength={200} value={l.specification} onChange={(e) => setLine(i, { specification: e.target.value })} /></Field>
                  <Field label="Value measured" htmlFor={`value-${i}`} className="sm:col-span-2"><Input id={`value-${i}`} maxLength={200} value={l.value} onChange={(e) => setLine(i, { value: e.target.value })} /></Field>
                  <Field label="Result" htmlFor={`result-${i}`} className="sm:col-span-2"><Select id={`result-${i}`} value={l.result} onChange={(e) => setLine(i, { result: e.target.value as 'PASS' | 'FAIL' })}><option value="PASS">Pass</option><option value="FAIL">Fail</option></Select></Field>
                  <Field label="Remarks" htmlFor={`lrem-${i}`} className="sm:col-span-2"><Input id={`lrem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                  <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => set({ lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => set({ lines: [...form.lines, emptyLine()] })}>Add parameter</Button>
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
