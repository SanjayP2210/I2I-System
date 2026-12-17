import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ORDER_STATUSES, OrderStatus, REPAIR_RESULTS, REPAIR_STATUS_LABEL, REPAIR_TYPES, repairActionRefusal, RepairResult, RepairType } from '@erp/shared';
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
import { LineTable } from './aftersalesUi';
import { FLOW_ACT_LABEL, Ref } from './aftersalesForm';
import { SerialMatch } from './serviceForm';
import { emptyRepair, PendingGrn, repairActions, RepairForm, repairFormError, RepairJobcard, RepairLineForm, repairNext, repairPayload, repairTotal, toRepairForm } from './repairForm';

const PATH = '/service/repairs';
const PERM = 'ser.repair_jobcard';
type UserRef = { id: string; fullName: string };
type ItemRef = Ref & { salesRate?: string | null };
const today = () => new Date().toISOString().slice(0, 10);

/** The work done: result, test report, who repaired and tested it. Saving it issues the parts from stock. */
function DonePanel({ d, onDone }: { d: RepairJobcard; onDone: (r: RepairJobcard) => void }) {
  const [f, setF] = useState({ result: 'REPAIRED' as RepairResult, testReport: '', conclusion: '', repairedById: null as string | null, repairedOn: today(), testedById: null as string | null, testedOn: today() });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: () => api<RepairJobcard>(`${PATH}/${d.id}/done`, { method: 'POST', json: { rowVersion: d.rowVersion, ...f, conclusion: f.conclusion.trim() || undefined } }), onSuccess: onDone,
  });
  const person = (id: 'repairedById' | 'testedById', label: string) => (
    <Field label={label} htmlFor={id}><RefSelect<UserRef> id={id} endpoint={`${PATH}/engineers`} value={f[id]} onChange={(v) => set({ [id]: v })} label={(x) => x.fullName} /></Field>
  );
  return (
    <Card className="space-y-3">
      <div className="text-sm font-medium">Record the work done</div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Result" htmlFor="result"><Select id="result" value={f.result} onChange={(e) => set({ result: e.target.value as RepairResult })}>{Object.entries(REPAIR_RESULTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {person('repairedById', 'Repaired by')}
        <Field label="Repaired on" htmlFor="repairedOn"><Input id="repairedOn" type="date" value={f.repairedOn} onChange={(e) => set({ repairedOn: e.target.value })} /></Field>
        {person('testedById', 'Tested by')}
        <Field label="Tested on" htmlFor="testedOn"><Input id="testedOn" type="date" value={f.testedOn} onChange={(e) => set({ testedOn: e.target.value })} /></Field>
        <Field label="Test report" htmlFor="testReport" className="sm:col-span-3"><Textarea id="testReport" rows={2} maxLength={2000} value={f.testReport} onChange={(e) => set({ testReport: e.target.value })} /></Field>
        <Field label="Conclusion" htmlFor="conclusion" className="sm:col-span-4"><Input id="conclusion" maxLength={1000} value={f.conclusion} onChange={(e) => set({ conclusion: e.target.value })} /></Field>
      </div>
      <p className="text-xs text-muted-foreground">{f.result === 'REPAIRED' ? 'The parts listed leave stock now.' : 'A machine that cannot be repaired takes no parts and carries no charges.'}</p>
      <SaveError error={save.error} />
      <Button size="sm" disabled={save.isPending || !f.testReport.trim() || !f.repairedById || !f.testedById} onClick={() => save.mutate()}>Save work done</Button>
    </Card>
  );
}

/** Bill, return and close a done card, in whatever order is left. */
function ClosePanel({ d, onDone }: { d: RepairJobcard; onDone: (r: RepairJobcard) => void }) {
  const next = repairNext(d);
  const [closing, setClosing] = useState({ closingRemarks: '', closedOn: today() });
  const act = useMutation({ mutationFn: (a: 'bill' | 'return') => api<RepairJobcard>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion } }), onSuccess: onDone });
  const close = useMutation({ mutationFn: () => api<RepairJobcard>(`${PATH}/${d.id}/close`, { method: 'POST', json: { rowVersion: d.rowVersion, ...closing } }), onSuccess: onDone });
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {next.bill && <Button size="sm" disabled={act.isPending} onClick={() => act.mutate('bill')}>Make service order</Button>}
        {next.return && <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => act.mutate('return')}>Make repair-return challan</Button>}
        {next.waiting && <span className="text-sm text-muted-foreground">{next.waiting}</span>}
      </div>
      <SaveError error={act.error} />
      {next.close && (
        <div className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-4">
            <Field label="Closing date" htmlFor="closedOn"><Input id="closedOn" type="date" value={closing.closedOn} onChange={(e) => setClosing({ ...closing, closedOn: e.target.value })} /></Field>
            <Field label="Closing remarks" htmlFor="closingRemarks" className="sm:col-span-3"><Input id="closingRemarks" maxLength={2000} value={closing.closingRemarks} onChange={(e) => setClosing({ ...closing, closingRemarks: e.target.value })} /></Field>
          </div>
          <SaveError error={close.error} />
          <Button size="sm" disabled={close.isPending || !closing.closingRemarks.trim()} onClick={() => close.mutate()}>Close job card</Button>
        </div>
      )}
    </Card>
  );
}

/**
 * /service/repairs/new and /:id (12 Stores "Repairing Job Card"): pick the machine from its repair GRN, find it by its
 * serial number for the warranty, list parts and labour, submit; once approved (another user) record the work, then
 * bill a chargeable repair, send the machine back on a repair-return challan and close.
 */
export default function RepairPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['repair-job-card', id], queryFn: () => api<RepairJobcard>(`${PATH}/${id}`), enabled: !!id });
  const d = doc.data;
  const mayEdit = !id ? can(user, `${PERM}.create`) : !!d && can(user, `${PERM}.edit`) && !repairActionRefusal(d.status, 'edit');
  const [changing, setChanging] = useState(false);
  const editable = mayEdit && (!id || d?.status !== 'AU' || changing);
  const [form, setForm] = useState<RepairForm>(() => emptyRepair(today(), params.get('serviceRequestId')));
  const [problem, setProblem] = useState<string | null>(null);
  const [matches, setMatches] = useState<SerialMatch[] | null>(null);
  useEffect(() => { if (d) { setForm(toRepairForm(d)); setChanging(false); } }, [d]);
  const set = (p: Partial<RepairForm>) => setForm((f) => ({ ...f, ...p }));
  const setLine = (i: number, p: Partial<RepairLineForm>) => set({ lines: form.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const done = async (r: RepairJobcard) => { qc.setQueryData(['repair-job-card', r.id], r); await qc.invalidateQueries({ queryKey: ['repair-job-cards'] }); };
  const lookup = useMutation({ mutationFn: () => api<{ items: SerialMatch[] }>(`${PATH}/serial-lookup?serialNo=${encodeURIComponent(form.serialNo)}&on=${form.docDate}`), onSuccess: (r) => setMatches(r.items) });
  const save = useMutation({
    mutationFn: () => api<RepairJobcard>(id ? `${PATH}/${id}` : PATH, { method: id ? 'PUT' : 'POST', json: { ...repairPayload(form), ...(id ? { rowVersion: d!.rowVersion } : {}) } }),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${PATH}/${r.id}`, { replace: true }); },
  });

  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who entered it cannot approve it.` : null;

  return (
    <>
      <PageHeader title={d ? `Repair job card ${d.docNo}` : 'New repair job card'} description={d ? `${d.branch.name} · ${d.party.name}` : 'A customer\'s machine received on a repair GRN'}
        actions={d && <><DocStatusBadge status={d.status} labels={REPAIR_STATUS_LABEL} /><PrintButton doc="repairs" id={d.id} /></>} />
      {d && <ActionBar path={PATH} d={d} available={repairActions(user, d)} labels={FLOW_ACT_LABEL} note={note} onDone={done} />}
      <div className="max-w-5xl space-y-4">
        {d && !editable && (
          <>
            <Card className="grid gap-3 text-sm sm:grid-cols-4">
              <Info label="Date">{formatDate(d.docDate)}</Info>
              <Info label="Type">{REPAIR_TYPES[d.repairType]}</Info>
              <Info label="Repair GRN"><Link className="underline" to={`/stores/grn/${d.grnLine.doc.id}`}>{d.grnLine.doc.docNo}</Link></Info>
              <Info label="Machine">{d.item.code} · {d.item.name}, {Number(d.qty)} {d.uom.code}</Info>
              <Info label="Serial no">{d.serial?.serialNo ?? '—'}</Info>
              <Info label="Warranty"><WarrantyBadge status={d.warrantyStatus} />{d.warrantyEnd ? ` to ${formatDate(d.warrantyEnd)}` : ''}</Info>
              <Info label="Sold on invoice">{d.invoice?.docNo ?? '—'}</Info>
              <Info label="Service request">{d.serviceRequest ? <Link className="underline" to={`/service/requests/${d.serviceRequest.id}`}>{d.serviceRequest.docNo}</Link> : '—'}</Info>
              <Info label="Fault">{d.fault}</Info>
              <Info label="Physical condition">{d.physicalCondition ?? '—'}</Info>
              <Info label="Missing parts">{d.missingParts ?? '—'}</Info>
              <Info label="Parts and labour">{formatINR(d.totalCharges)}{d.repairType === 'WARRANTY' ? ' (not billed)' : ''}</Info>
              {d.result && <Info label="Result">{REPAIR_RESULTS[d.result]}; repaired by {d.repairedByName} on {formatDate(d.repairedOn)}</Info>}
              {d.testReport && <Info label="Test report">{d.testReport} ({d.testedByName}, {formatDate(d.testedOn)})</Info>}
              {d.order && <Info label="Service order"><Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link> ({ORDER_STATUSES[d.order.status as OrderStatus]}){d.invoices.filter((i) => i.docNo).map((i) => <span key={i.id}>, invoice <Link className="underline" to={`/dispatch/invoices/${i.id}`}>{i.docNo}</Link></span>)}</Info>}
              {d.challans.length > 0 && <Info label="Repair return">{d.challans.map((c) => <Link key={c.id} className="underline" to={`/dispatch/challans/${c.id}`}>{c.docNo ?? 'Draft challan'}</Link>)}</Info>}
              <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
              <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
              {d.closedOn && <Info label="Closed">{formatDate(d.closedOn)} by {d.closedByName}: {d.closingRemarks}</Info>}
              {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            </Card>
            {d.lines.length > 0 && <LineTable head={['#', 'Part or labour', 'From', 'Qty', 'Rate', 'Amount', 'Remarks']}
              rows={d.lines.map((l) => [l.seq, `${l.item.code} · ${l.item.name}`, l.isService ? 'Service' : l.godown?.code ?? '—', `${Number(l.qty)} ${l.uom.code}`, formatINR(l.rate), formatINR(l.amount), l.remarks ?? '—'])} />}
            {mayEdit && d.status === 'AU' && <Button size="sm" variant="secondary" onClick={() => setChanging(true)}>Change parts or labour (approved again)</Button>}
            {d.status === 'AU' && can(user, `${PERM}.edit`) && <DonePanel d={d} onDone={done} />}
            {d.status === 'RD' && can(user, `${PERM}.edit`) && <ClosePanel d={d} onDone={done} />}
          </>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const why = repairFormError(form); setProblem(why); if (!why) save.mutate(); }}>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <Field label="Machine on repair GRN" htmlFor="grnLineId" className="sm:col-span-2" hint="Stores receives it on a GRN of type Repairing material">
                <RefSelect<PendingGrn> id="grnLineId" endpoint={`${PATH}/pending-grns`} searchable value={form.grnLineId} onChange={(v) => set({ grnLineId: v })} label={(g) => `${g.grn.docNo} · ${g.party.name} · ${g.item.code}`}
                  current={d ? { id: d.grnLine.id, grn: d.grnLine.doc, party: d.party, item: d.item, qty: d.grnLine.qty, left: Number(d.qty) } : null} />
              </Field>
              <Field label="Type" htmlFor="repairType"><Select id="repairType" value={form.repairType} onChange={(e) => set({ repairType: e.target.value as RepairType })}>{Object.entries(REPAIR_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Serial no" htmlFor="serialNo" className="sm:col-span-2" hint="Brings the invoice and the warranty; a warranty repair needs it or the invoice"><Input id="serialNo" maxLength={60} value={form.serialNo} onChange={(e) => set({ serialNo: e.target.value, serialId: null })} /></Field>
              <div className="flex items-end"><Button type="button" size="sm" variant="secondary" disabled={!form.serialNo.trim() || lookup.isPending} onClick={() => lookup.mutate()}>Find machine</Button></div>
              <div className="sm:col-span-4">
                <SaveError error={lookup.error} />
                {matches && !matches.length && <Alert tone="info">No machine with this serial number on an issued invoice.</Alert>}
                {matches?.map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center gap-3 rounded border p-2 text-sm">
                    <span className="font-mono text-xs">{m.serialNo}</span><span>{m.item.code} · {m.item.name}</span><span>{m.party.name}</span><WarrantyBadge status={m.warranty} />
                    <Button type="button" size="sm" onClick={() => { set({ serialId: m.id, serialNo: m.serialNo, repairType: m.warranty === 'IN_WARRANTY' ? 'WARRANTY' : 'CHARGEABLE' }); setMatches(null); }}>Use this machine</Button>
                  </div>
                ))}
                {form.serialId && <span className="text-sm text-muted-foreground">Machine {form.serialNo} found.</span>}
              </div>
              <Field label="Fault" htmlFor="fault" className="sm:col-span-4"><Textarea id="fault" rows={2} maxLength={2000} value={form.fault} onChange={(e) => set({ fault: e.target.value })} /></Field>
              <Field label="Physical condition" htmlFor="physicalCondition" className="sm:col-span-2"><Input id="physicalCondition" maxLength={500} value={form.physicalCondition} onChange={(e) => set({ physicalCondition: e.target.value })} /></Field>
              <Field label="Missing parts" htmlFor="missingParts" className="sm:col-span-2"><Input id="missingParts" maxLength={500} value={form.missingParts} onChange={(e) => set({ missingParts: e.target.value })} /></Field>
              <Field label="Remarks" htmlFor="remarks" className="sm:col-span-4"><Input id="remarks" maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
            </Card>
            <Card className="space-y-2">
              <div className="flex items-center justify-between text-sm font-medium"><span>Parts and labour</span><span>{formatINR(repairTotal(form))}</span></div>
              {form.lines.map((l, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-12">
                  <Field label="Part or service item" htmlFor={`item-${i}`} className="sm:col-span-5">
                    <RefSelect<ItemRef> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} onChange={(v, row) => setLine(i, { itemId: v, item: row ?? null, rate: row?.salesRate ? String(Number(row.salesRate)) : l.rate })} label={(x) => `${x.code} · ${x.name}`} current={l.item} />
                  </Field>
                  <Field label="Qty" htmlFor={`qty-${i}`} className="sm:col-span-1"><Input id={`qty-${i}`} type="number" min={0} step="any" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                  <Field label="Rate (₹)" htmlFor={`rate-${i}`} className="sm:col-span-2"><Input id={`rate-${i}`} type="number" min={0} step="any" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field>
                  <Field label="Remarks" htmlFor={`rem-${i}`} className="sm:col-span-3"><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => set({ lines: [...form.lines, { itemId: null, item: null, qty: '1', rate: '', remarks: '' }] })}>Add part or labour</Button>
            </Card>
            {problem && <Alert>{problem}</Alert>}
            <SaveError error={save.error} />
            <div className="flex gap-2">
              <Button type="submit" disabled={save.isPending}>{id ? 'Save changes' : 'Save draft'}</Button>
              <Button type="button" variant="ghost" onClick={() => (changing ? setChanging(false) : navigate(PATH))}>Back</Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
