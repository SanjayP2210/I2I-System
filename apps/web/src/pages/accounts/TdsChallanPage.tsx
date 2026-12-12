import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { TdsChallan, TdsSection } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { challanFormTotal, emptyTdsChallanForm, formFromTdsChallan, tdsChallanBody, TdsChallanForm, tdsChallanProblem } from './payablesForm';

const PATH = '/accounts/tds-challans';

/**
 * /accounts/tds-challans/new and /accounts/tds-challans/:id (4c-1): a TDS challan as paid: the section and the period
 * it pays, the challan serial number and date, the BSR code of the bank branch, the date paid, TDS, interest and fee.
 * Changed with the current version; a challan entered by mistake is deactivated with a reason, never deleted.
 */
export default function TdsChallanPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['tds-challan', id], queryFn: () => api<TdsChallan>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.tds_challan.create') : !!d && d.isActive && can(user, 'acc.tds_challan.edit');
  const [form, setForm] = useState<TdsChallanForm>(emptyTdsChallanForm());
  useEffect(() => { if (d) setForm(formFromTdsChallan(d)); }, [d]);
  const set = <K extends keyof TdsChallanForm>(k: K, v: TdsChallanForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const sections = useQuery({
    queryKey: ['/accounts/tds-sections', 'approved'],
    queryFn: () => api<{ items: TdsSection[] }>(`/accounts/tds-sections${qs({ approvalStatus: 'APPROVED', pageSize: 100 })}`),
    enabled: editable && can(user, 'acc.tds_section.view'),
  });
  const codes = [...new Set((sections.data?.items ?? []).map((s) => s.code))].sort();

  const done = async (r: TdsChallan) => {
    qc.setQueryData(['tds-challan', r.id], r);
    await qc.invalidateQueries({ queryKey: ['tds-challan'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = tdsChallanProblem(form);
  const save = useMutation({ mutationFn: () => api<TdsChallan>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: tdsChallanBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New TDS challan' : `TDS challan ${d!.challanNo}`}
        description={d ? `${d.sectionCode} · ${formatDate(d.challanDate)} · BSR ${d.bsrCode} · ${formatINR(d.total)}` : 'TDS paid to the government, as on the bank counterfoil'}
        actions={d && (d.isActive ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>)} />
      {editable ? (
        <form className="max-w-4xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="TDS section" htmlFor="sectionCode">
              {codes.length ? (
                <Select id="sectionCode" value={form.sectionCode} onChange={(e) => set('sectionCode', e.target.value)}>
                  <option value="">—</option>
                  {form.sectionCode && !codes.includes(form.sectionCode) && <option value={form.sectionCode}>{form.sectionCode}</option>}
                  {codes.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              ) : <Input id="sectionCode" className="font-mono uppercase" maxLength={20} value={form.sectionCode} onChange={(e) => set('sectionCode', e.target.value)} />}
            </Field>
            <Field label="Period from" htmlFor="periodFrom" hint="The deductions the challan pays"><Input id="periodFrom" type="date" value={form.periodFrom} onChange={(e) => set('periodFrom', e.target.value)} /></Field>
            <Field label="Period to" htmlFor="periodTo"><Input id="periodTo" type="date" value={form.periodTo} onChange={(e) => set('periodTo', e.target.value)} /></Field>
            <Field label="Challan serial number" htmlFor="challanNo"><Input id="challanNo" className="font-mono" maxLength={20} value={form.challanNo} onChange={(e) => set('challanNo', e.target.value)} /></Field>
            <Field label="Challan date" htmlFor="challanDate"><Input id="challanDate" type="date" value={form.challanDate} onChange={(e) => set('challanDate', e.target.value)} /></Field>
            <Field label="BSR code" htmlFor="bsrCode" hint="7 digits of the bank branch"><Input id="bsrCode" className="font-mono" inputMode="numeric" maxLength={7} value={form.bsrCode} onChange={(e) => set('bsrCode', e.target.value)} /></Field>
            <Field label="Paid on" htmlFor="paidOn"><Input id="paidOn" type="date" value={form.paidOn} onChange={(e) => set('paidOn', e.target.value)} /></Field>
            <Field label="TDS (₹)" htmlFor="tdsAmount"><Input id="tdsAmount" type="number" min={0} step="0.01" value={form.tdsAmount} onChange={(e) => set('tdsAmount', e.target.value)} /></Field>
            <Field label="Interest (₹, optional)" htmlFor="interest"><Input id="interest" type="number" min={0} step="0.01" value={form.interest} onChange={(e) => set('interest', e.target.value)} /></Field>
            <Field label="Fee (₹, optional)" htmlFor="fee"><Input id="fee" type="number" min={0} step="0.01" value={form.fee} onChange={(e) => set('fee', e.target.value)} /></Field>
            <Info label="Total paid"><strong>{formatINR(challanFormTotal(form))}</strong></Info>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      ) : d && (
        <Card className="grid max-w-4xl gap-3 text-sm sm:grid-cols-3">
          <Info label="Section">{d.sectionCode}</Info>
          <Info label="Period">{formatDate(d.periodFrom)} to {formatDate(d.periodTo)}</Info>
          <Info label="Challan">{d.challanNo}, {formatDate(d.challanDate)}</Info>
          <Info label="BSR code">{d.bsrCode}</Info>
          <Info label="Paid on">{formatDate(d.paidOn)}</Info>
          <Info label="TDS">{formatINR(d.tdsAmount)}</Info>
          <Info label="Interest">{formatINR(d.interest)}</Info>
          <Info label="Fee">{formatINR(d.fee)}</Info>
          <Info label="Total"><strong>{formatINR(d.total)}</strong></Info>
          {d.inactiveReason && <Info label="Deactivated because">{d.inactiveReason}</Info>}
          {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
        </Card>
      )}
      {d && <Deactivate d={d} onDone={done} />}
      {d && !editable && <div className="mt-4"><Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link></div>}
    </>
  );
}

/** Deactivates a challan entered by mistake, with a reason typed on the page (not a pop-up). */
function Deactivate({ d, onDone }: { d: TdsChallan; onDone: (r: TdsChallan) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: () => api<TdsChallan>(`${PATH}/${d.id}/deactivate`, { method: 'POST', json: { rowVersion: d.rowVersion, reason: reason.trim() } }),
    onSuccess: (r) => { setOpen(false); setReason(''); onDone(r); },
  });
  if (!d.isActive || !can(user, 'acc.tds_challan.edit')) return null;
  return (
    <Card className="mt-4 max-w-4xl space-y-3">
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Deactivate</Button>
          <span className="text-xs text-muted-foreground">For a challan entered by mistake: it leaves the TDS return and is kept with the reason.</span>
        </div>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(); }}>
          <Field label="Reason to deactivate" htmlFor="deactivateReason" className="min-w-72 flex-1">
            <Input id="deactivateReason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>Deactivate</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}
