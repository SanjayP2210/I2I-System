import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import type { TdsApprovalCode, TdsSection } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';
import { Info } from '../production/productionUi';
import { emptyTdsSectionForm, formFromTdsSection, tdsSectionBody, TdsSectionForm, tdsSectionProblem } from './payablesForm';

const PATH = '/accounts/tds-sections';
const TONE = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success', REJECTED: 'danger' } as const;
const LABEL: Record<TdsApprovalCode, string> = { DRAFT: 'Draft', SUBMITTED: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Rejected' };

export const TdsApprovalBadge = ({ status }: { status: TdsApprovalCode }) => <Badge tone={TONE[status] ?? 'neutral'}>{LABEL[status] ?? status}</Badge>;

/**
 * /accounts/tds-sections/new and /accounts/tds-sections/:id: one dated rate of a section. A draft or rejected row is
 * edited and submitted; another user approves or rejects it (with a reason). An approved rate is never edited: it is
 * ended on a date and a new row starts the next day.
 */
export default function TdsSectionPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['tds-section', id], queryFn: () => api<TdsSection>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.tds_section.create') : !!d && can(user, 'acc.tds_section.edit') && (d.approvalStatus === 'DRAFT' || d.approvalStatus === 'REJECTED');
  const [form, setForm] = useState<TdsSectionForm>(emptyTdsSectionForm());
  useEffect(() => { if (d) setForm(formFromTdsSection(d)); }, [d]);
  const set = <K extends keyof TdsSectionForm>(k: K, v: TdsSectionForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const done = async (r: TdsSection) => {
    qc.setQueryData(['tds-section', r.id], r);
    await qc.invalidateQueries({ queryKey: ['tds-section'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['/accounts/tds-sections'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = tdsSectionProblem(form);
  const save = useMutation({
    mutationFn: (draft: boolean) => api<TdsSection>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: tdsSectionBody(form, { draft, rowVersion: d?.rowVersion }) }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New TDS rate' : `TDS ${d!.code}: ${d!.name}`} description={d ? `${Number(d.ratePct)}% from ${formatDate(d.effectiveFrom)}${d.effectiveTo ? ` to ${formatDate(d.effectiveTo)}` : ''}` : 'A section and its rate from a date'}
        actions={d && <TdsApprovalBadge status={d.approvalStatus} />} />
      {d && <Decide d={d} onDone={done} />}
      {d && <EndRate d={d} onDone={done} />}
      {editable ? (
        <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(false); }}>
          <Card className="grid gap-3 sm:grid-cols-2">
            <Field label="Section code" htmlFor="code" hint="For example 194C; one code has many dated rows"><Input id="code" className="font-mono uppercase" maxLength={20} value={form.code} onChange={(e) => set('code', e.target.value)} /></Field>
            <Field label="Name" htmlFor="name"><Input id="name" maxLength={200} value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="Rate (%)" htmlFor="ratePct"><Input id="ratePct" type="number" min={0} max={100} step="0.01" value={form.ratePct} onChange={(e) => set('ratePct', e.target.value)} /></Field>
            <label className="flex items-center gap-2 pt-6 text-sm"><Checkbox checked={form.onBasic} onChange={(e) => set('onBasic', e.target.checked)} /> On the basic amount (before GST); off: on the bill total</label>
            <Field label="In force from" htmlFor="effectiveFrom"><Input id="effectiveFrom" type="date" value={form.effectiveFrom} onChange={(e) => set('effectiveFrom', e.target.value)} /></Field>
            <Field label="In force to (optional)" htmlFor="effectiveTo" hint="Blank: until ended"><Input id="effectiveTo" type="date" value={form.effectiveTo} onChange={(e) => set('effectiveTo', e.target.value)} /></Field>
          </Card>
          {d?.rejectReason && <Alert tone="info">Rejected: {d.rejectReason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : 'Save and submit for approval'}</Button>
            <Button type="button" variant="secondary" disabled={save.isPending || !!problem} onClick={() => save.mutate(true)}>Save as draft</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      ) : d && (
        <Card className="grid max-w-3xl gap-3 text-sm sm:grid-cols-3">
          <Info label="Section">{d.code}</Info>
          <Info label="Name">{d.name}</Info>
          <Info label="Rate">{Number(d.ratePct)}%</Info>
          <Info label="On">{d.onBasic ? 'Basic amount (before GST)' : 'Bill total'}</Info>
          <Info label="From">{formatDate(d.effectiveFrom)}</Info>
          <Info label="To">{d.effectiveTo ? formatDate(d.effectiveTo) : 'Open'}</Info>
          {d.rejectReason && <Info label="Rejected because">{d.rejectReason}</Info>}
        </Card>
      )}
      {d && !editable && <div className="mt-4"><Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link></div>}
    </>
  );
}

/** Approve or reject a rate waiting for approval; reject asks for a reason on the page. The maker cannot decide (server checks). */
function Decide({ d, onDone }: { d: TdsSection; onDone: (r: TdsSection) => void }) {
  const { user } = useAuth();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: 'approve' | 'reject') => api<TdsSection>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(a === 'reject' ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setRejecting(false); setReason(''); onDone(r); },
  });
  if (d.approvalStatus !== 'SUBMITTED' || !can(user, 'acc.tds_section.approve')) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={act.isPending} onClick={() => act.mutate('approve')}>Approve</Button>
        <Button size="sm" variant="secondary" disabled={act.isPending} onClick={() => setRejecting(true)}>Reject</Button>
        <span className="text-xs text-muted-foreground">The user who entered the rate cannot approve it.</span>
      </div>
      {rejecting && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate('reject'); }}>
          <Field label="Reason to reject" htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>Reject</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

/** Ends an approved rate on a date; a new rate is added as a new row from the next day. */
function EndRate({ d, onDone }: { d: TdsSection; onDone: (r: TdsSection) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const act = useMutation({
    mutationFn: () => api<TdsSection>(`${PATH}/${d.id}/end`, { method: 'POST', json: { rowVersion: d.rowVersion, effectiveTo: to } }),
    onSuccess: (r) => { setOpen(false); setTo(''); onDone(r); },
  });
  if (d.approvalStatus !== 'APPROVED' || !can(user, 'acc.tds_section.edit')) return null;
  return (
    <Card className="mb-4 space-y-3">
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>End this rate</Button>
          <span className="text-xs text-muted-foreground">An approved rate is not changed: end it, then add the new rate from the next day.</span>
        </div>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(); }}>
          <Field label="Last day in force" htmlFor="endTo"><Input id="endTo" type="date" min={d.effectiveFrom} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !to || to < d.effectiveFrom}>End rate</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}
