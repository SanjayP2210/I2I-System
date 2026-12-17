import { useEffect, useState } from 'react';
import { PrintButton } from '@/components/PrintButton';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PROD_REASON_ACTIONS, ProdAction, prodActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatNumber } from '@/lib/format';
import { EligibleOrder, ProdOrder } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info, ProdStatusBadge } from './productionUi';

const today = () => new Date().toISOString().slice(0, 10);
const d10 = (s: string | null | undefined) => s?.slice(0, 10) ?? '';
interface Form { orderId: string; itemId: string; qty: string; docDate: string; plannedStart: string; plannedEnd: string; remarks: string }

type Act = Exclude<ProdAction, 'edit' | 'progress'>;
const LABEL: Record<Act, string> = { submit: 'Submit for approval', approve: 'Approve', reject: 'Reject', cancel: 'Cancel' };
const PERM: Record<Act, string> = { submit: 'prd.order.edit', approve: 'prd.order.approve', reject: 'prd.order.approve', cancel: 'prd.order.cancel' };

/**
 * /production/orders/new (?orderId=) and /production/orders/:id: the form while a draft or rejected; otherwise the
 * record view with its approval actions and the progress entries (13: work happens from the record, inline).
 */
export default function ProdOrderPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['prod-orders', id], queryFn: () => api<ProdOrder>(`/production/orders/${id}`), enabled: !isNew });
  const p = doc.data;
  const editable = isNew ? can(user, 'prd.order.create') : !!p && can(user, 'prd.order.edit') && !prodActionRefusal({ status: p.status }, 'edit');
  const eligible = useQuery({ queryKey: ['prod-orders', 'eligible'], queryFn: () => api<EligibleOrder[]>('/production/orders/eligible'), enabled: isNew });
  const [form, setForm] = useState<Form>({ orderId: params.get('orderId') ?? '', itemId: '', qty: '', docDate: today(), plannedStart: '', plannedEnd: '', remarks: '' });
  useEffect(() => {
    if (p) setForm({ orderId: p.orderId, itemId: p.itemId, qty: String(Number(p.qty)), docDate: d10(p.docDate), plannedStart: d10(p.plannedStart), plannedEnd: d10(p.plannedEnd), remarks: p.remarks ?? '' });
  }, [p]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const chosen = eligible.data?.find((o) => o.id === form.orderId);
  const product = (chosen?.products ?? (p?.product ? [p.product] : [])).find((x) => x.itemId === form.itemId);

  const done = async (r: ProdOrder) => {
    qc.setQueryData(['prod-orders', r.id], r);
    await qc.invalidateQueries({ queryKey: ['prod-orders'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id || q.queryKey.length > 2 });
    if (isNew) navigate(`/production/orders/${r.id}`, { replace: true });
  };
  const save = useMutation({
    mutationFn: () => api<ProdOrder>(isNew ? '/production/orders' : `/production/orders/${id}`, {
      method: isNew ? 'POST' : 'PUT',
      json: {
        orderId: form.orderId, itemId: form.itemId, qty: Number(form.qty), docDate: form.docDate, remarks: form.remarks.trim() || undefined,
        plannedStart: form.plannedStart || undefined, plannedEnd: form.plannedEnd || undefined, ...(p ? { rowVersion: p.rowVersion } : {}),
      },
    }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New production order' : `Production order ${p!.docNo}`}
        description={p ? `${p.order.party.name} · order ${p.order.docNo} · ${p.branch.name}` : 'For a cleared order in planning: one product, its quantity and dates; numbered when saved'}
        actions={p && <><ProdStatusBadge status={p.status} started={!!p.startedAt} /><PrintButton doc="production-orders" id={p.id} /></>} />
      {p && <Actions prod={p} onDone={done} />}
      {editable ? (
        <form className="max-w-4xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-2">
            <Field label="Order (cleared and in planning)" htmlFor="orderId">
              {isNew ? (
                <Select id="orderId" value={form.orderId} onChange={(e) => { const o = eligible.data?.find((x) => x.id === e.target.value); setForm((f) => ({ ...f, orderId: e.target.value, itemId: '', plannedStart: d10(o?.productionStart), plannedEnd: d10(o?.productionEnd) })); }}>
                  <option value="">Choose…</option>
                  {eligible.data?.map((o) => <option key={o.id} value={o.id}>{o.docNo} · {o.party.name}</option>)}
                </Select>
              ) : <Input id="orderId" disabled value={p!.order.docNo} />}
            </Field>
            <Field label="Product" htmlFor="itemId" hint={product ? `Ordered ${formatNumber(product.orderQty)}, still to produce ${formatNumber(product.pendingQty)}, ${product.bomLines} BOM lines` : undefined}>
              <Select id="itemId" value={form.itemId} onChange={(e) => set('itemId', e.target.value)}>
                <option value="">Choose…</option>
                {(chosen?.products ?? (p?.product ? [p.product] : [])).map((x) => <option key={x.itemId} value={x.itemId}>{x.code}: {x.name}{x.bomLines ? '' : ' (no BOM)'}</option>)}
              </Select>
            </Field>
            <Field label="Quantity" htmlFor="qty"><Input id="qty" type="number" min={0} step="0.0001" value={form.qty} onChange={(e) => set('qty', e.target.value)} /></Field>
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            <Field label="Planned start (blank: the order's production start)" htmlFor="plannedStart"><Input id="plannedStart" type="date" value={form.plannedStart} onChange={(e) => set('plannedStart', e.target.value)} /></Field>
            <Field label="Planned end (blank: the order's production end)" htmlFor="plannedEnd"><Input id="plannedEnd" type="date" value={form.plannedEnd} onChange={(e) => set('plannedEnd', e.target.value)} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-2"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          {isNew && eligible.data && !eligible.data.length && <Alert tone="info">No order is ready: an order must be authorised, cleared by Order Clearance and moved to planning first.</Alert>}
          {p?.reason && <Alert tone="info">Rejected: {p.reason}</Alert>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !form.orderId || !form.itemId || !form.qty}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to="/production/orders"><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      ) : p && <Record prod={p} onDone={done} />}
    </>
  );
}

function Actions({ prod: p, onDone }: { prod: ProdOrder; onDone: (r: ProdOrder) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<Act | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: Act) => api<ProdOrder>(`/production/orders/${p.id}/${a}`, { method: 'POST', json: { rowVersion: p.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = (Object.keys(LABEL) as Act[]).filter((a) => !prodActionRefusal({ status: p.status, completedQty: Number(p.completedQty) }, a) && can(user, PERM[a]));
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => (PROD_REASON_ACTIONS.includes(a) ? setAsking(a) : act.mutate(a))}>{LABEL[a]}</Button>)}
        {p.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{p.approvalStep ? ` (step ${p.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ prod: p, onDone }: { prod: ProdOrder; onDone: (r: ProdOrder) => void }) {
  const { user } = useAuth();
  const [qty, setQty] = useState('');
  const [entryDate, setEntryDate] = useState(today());
  const [remarks, setRemarks] = useState('');
  const progress = useMutation({
    mutationFn: () => api<ProdOrder>(`/production/orders/${p.id}/progress`, { method: 'POST', json: { rowVersion: p.rowVersion, qty: Number(qty), entryDate, remarks: remarks.trim() || undefined } }),
    onSuccess: (r) => { setQty(''); setRemarks(''); onDone(r); },
  });
  const left = Number(p.qty) - Number(p.completedQty);
  return (
    <div className="max-w-5xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Order"><Link className="underline" to={`/orders/${p.order.id}`}>{p.order.docNo}</Link></Info>
        <Info label="Product">{p.item.code}: {p.item.name}</Info>
        <Info label="Quantity">{formatNumber(p.qty)} {p.uom.code} · made {formatNumber(p.completedQty)}</Info>
        <Info label="Date">{formatDate(p.docDate)}</Info>
        <Info label="Planned">{p.plannedStart ? formatDate(p.plannedStart) : '—'} to {p.plannedEnd ? formatDate(p.plannedEnd) : '—'}</Info>
        <Info label="Submitted by">{p.enteredByName ?? '—'}</Info>
        <Info label="Authorised by">{p.authByName ? `${p.authByName}, ${formatDateTime(p.authAt)}` : '—'}</Info>
        <Info label="Order BOM"><Link className="underline" to={`/production/order-boms/${p.order.id}`}>Open</Link></Info>
        {p.reason && <Info label={p.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{p.reason}</Info>}
        {p.completedAt && <Info label="Completed">{formatDateTime(p.completedAt)}</Info>}
      </Card>
      <Card className="space-y-3 text-sm">
        <h2 className="text-sm font-semibold">Progress</h2>
        {p.progress.length ? p.progress.map((e) => <div key={e.id}>{formatDate(e.entryDate)}: {formatNumber(e.qty)} {p.uom.code}{e.remarks ? ` · ${e.remarks}` : ''} <span className="text-muted-foreground">({e.byName})</span></div>) : <p className="text-muted-foreground">No progress yet. The first entry moves the order to Part Execute.</p>}
        {p.status === 'AU' && can(user, 'prd.order.edit') && (
          <form className="flex flex-wrap items-end gap-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); progress.mutate(); }}>
            <Field label={`Quantity made (up to ${formatNumber(left)})`} htmlFor="pqty"><Input id="pqty" type="number" min={0} step="0.0001" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
            <Field label="Date" htmlFor="pdate"><Input id="pdate" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} /></Field>
            <Field label="Remarks" htmlFor="premarks" className="min-w-60 flex-1"><Input id="premarks" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
            <Button type="submit" size="sm" disabled={progress.isPending || !qty}>Record progress</Button>
          </form>
        )}
        <SaveError error={progress.error} />
      </Card>
    </div>
  );
}
