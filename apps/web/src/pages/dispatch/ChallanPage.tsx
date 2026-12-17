import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CHALLAN_REASON_ACTIONS, CHALLAN_TYPE_CODES, CHALLAN_TYPES, challanActionRefusal, isReturnableChallan } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Challan, Invoice } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { ChallanStatusBadge, challanTypeName, InvoiceStatusBadge } from './dispatchUi';
import { CHALLAN_ACT_LABEL, ChallanAct, challanActions, challanBody, ChallanForm, emptyChallanForm, formFromChallan, canInvoiceChallan } from './challanForm';
import { ChallanReceive } from './ChallanReceive';
import { SerialEditor } from './SerialEditor';
import { GodownPick, usePlaces } from './GodownPick';
import { NO_PLACE } from './places';

interface FromOrder { lines: { id: string; seq: number; itemId: string; item: { code: string; name: string }; uom: { code: string }; qty: string; rate: string; pending: number }[] }

/**
 * /dispatch/challans/new (a challan without an order) and /dispatch/challans/:id: the form while a draft or rejected
 * (quantities per order line, or the party and items), otherwise the record view with its actions, serial numbers and
 * Make invoice (one click from an issued challan against an order).
 */
export default function ChallanPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['challans', id], queryFn: () => api<Challan>(`/dispatch/challans/${id}`), enabled: !isNew });
  const ch = doc.data;
  const editable = isNew ? can(user, 'dis.challan.create') : !!ch && can(user, 'dis.challan.edit') && !challanActionRefusal(ch.status, 'edit');
  const [form, setForm] = useState<ChallanForm>(emptyChallanForm());
  const set = <K extends keyof ChallanForm>(k: K, v: ChallanForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const againstOrder = form.challanType === 'AGAINST_ORDER';
  const source = useQuery({
    queryKey: ['challans', 'from-order', form.orderId], queryFn: () => api<FromOrder>(`/dispatch/challans/from-order/${form.orderId}`),
    enabled: editable && againstOrder && !!form.orderId && can(user, 'dis.challan.create'),
  });
  useEffect(() => { if (ch) setForm(formFromChallan(ch)); }, [ch]);
  // Godowns of the branch with the usable stock of the items on the form (3a-2).
  const places = usePlaces('/dispatch/challans', againstOrder ? (source.data?.lines ?? []).map((l) => l.itemId) : form.items.map((l) => l.itemId), editable);

  // The saved record first (its new rowVersion), so the next action never sends a stale one.
  const done = async (r: Challan) => {
    qc.setQueryData(['challans', r.id], r);
    await qc.invalidateQueries({ queryKey: ['challans'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id || q.queryKey.length > 2 });
    if (isNew) navigate(`/dispatch/challans/${r.id}`, { replace: true });
  };
  const save = useMutation({
    mutationFn: () => api<Challan>(isNew ? '/dispatch/challans' : `/dispatch/challans/${id}`, { method: isNew ? 'POST' : 'PUT', json: challanBody(form, ch?.rowVersion) }),
    onSuccess: done,
  });
  const toInvoice = useMutation({
    mutationFn: () => api<Invoice>(`/dispatch/challans/${id}/invoice`, { method: 'POST' }),
    onSuccess: async (inv) => { await qc.invalidateQueries({ queryKey: ['invoices'] }); navigate(`/dispatch/invoices/${inv.id}`); },
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const own = (orderLineId: string) => Number(ch?.lines.find((l) => l.orderLineId === orderLineId)?.qty ?? 0);
  const body = challanBody(form);

  return (
    <>
      <PageHeader title={isNew ? 'New challan' : `Challan ${ch!.docNo ?? '(not issued yet)'}`}
        description={ch ? `${challanTypeName(ch.challanType)} · ${ch.party.name}${ch.order ? ` · order ${ch.order.docNo}` : ''} · ${ch.branch.name}` : 'Goods sent without a sale: sample, returnable or repair return. Against an order, use Make challan on the list.'}
        actions={ch && <><ChallanStatusBadge status={ch.status} /><PrintButton doc="challans" id={ch.id} /></>} />
      {ch && <Actions ch={ch} onDone={done} />}
      {ch && canInvoiceChallan(user, ch) && (
        <Card className="mb-4 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={toInvoice.isPending} onClick={() => toInvoice.mutate()}>{toInvoice.isPending ? 'Making…' : 'Make invoice'}</Button>
          <span className="text-xs text-muted-foreground">A draft invoice with this challan's lines, quantities and serial numbers.</span>
          <SaveError error={toInvoice.error} />
        </Card>
      )}
      {editable ? (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Challan type" htmlFor="challanType">
              <Select id="challanType" value={form.challanType} disabled={!isNew} onChange={(e) => set('challanType', e.target.value)}>
                {CHALLAN_TYPE_CODES.filter((t) => !isNew || t !== 'AGAINST_ORDER').map((t) => <option key={t} value={t}>{CHALLAN_TYPES[t]}</option>)}
              </Select>
            </Field>
            {againstOrder ? <Field label="Order" htmlFor="orderId"><Input id="orderId" disabled value={ch?.order?.docNo ?? ''} /></Field> : (
              <Field label="Party" htmlFor="partyId">
                <RefSelect id="partyId" endpoint="/masters/parties" value={form.partyId} onChange={(v) => set('partyId', v ?? '')} label={(p: { id: string; code: string; name: string }) => `${p.code} · ${p.name}`} searchable current={ch?.party} />
              </Field>
            )}
            <Field label="Challan date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            {isReturnableChallan(form.challanType) && (
              <Field label="Expected back on" htmlFor="expectedReturnDate" hint={form.challanType === 'SAMPLE' ? 'When the sample is lent' : undefined}><Input id="expectedReturnDate" type="date" required={form.challanType === 'RETURNABLE'} value={form.expectedReturnDate} onChange={(e) => set('expectedReturnDate', e.target.value)} /></Field>
            )}
            <Field label="Ship-to address" htmlFor="shipToAddress"><Textarea id="shipToAddress" rows={2} maxLength={500} value={form.shipToAddress} onChange={(e) => set('shipToAddress', e.target.value)} /></Field>
            <Field label="Transporter" htmlFor="transporterName"><Input id="transporterName" maxLength={120} value={form.transporterName} onChange={(e) => set('transporterName', e.target.value)} /></Field>
            <Field label="Vehicle no" htmlFor="vehicleNo"><Input id="vehicleNo" maxLength={20} value={form.vehicleNo} onChange={(e) => set('vehicleNo', e.target.value)} /></Field>
            <Field label="LR no" htmlFor="lrNo"><Input id="lrNo" maxLength={30} value={form.lrNo} onChange={(e) => set('lrNo', e.target.value)} /></Field>
            <Field label="LR date" htmlFor="lrDate"><Input id="lrDate" type="date" value={form.lrDate} onChange={(e) => set('lrDate', e.target.value)} /></Field>
            <Field label="E-way bill no" htmlFor="ewayNo" hint="12 digits, when one was made for this movement"><Input id="ewayNo" inputMode="numeric" maxLength={12} value={form.ewayNo} onChange={(e) => set('ewayNo', e.target.value)} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          {againstOrder && source.data && (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Ordered</th><th className="px-3 py-2 text-right">Left</th><th className="px-3 py-2">Dispatch now</th><th className="px-3 py-2">From godown</th></tr>
                </thead>
                <tbody>
                  {source.data.lines.map((l) => {
                    const left = l.pending + own(l.id);
                    return (
                      <tr key={l.id} className="border-t border-border">
                        <td className="px-3 py-2">{l.seq}</td>
                        <td className="px-3 py-2">{l.item.code}: {l.item.name}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(left)}</td>
                        <td className="px-3 py-2"><Input aria-label={`Quantity for line ${l.seq}`} className="w-28" type="number" min={0} max={left} step="0.0001" disabled={left <= 0}
                          value={form.qty[l.id] ?? ''} onChange={(e) => set('qty', { ...form.qty, [l.id]: e.target.value })} /></td>
                        <td className="px-3 py-2"><GodownPick id={`godown-${l.seq}`} places={places.data} itemId={l.itemId} disabled={left <= 0} value={form.place[l.id] ?? NO_PLACE}
                          onChange={(v) => set('place', { ...form.place, [l.id]: v })} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
          {!againstOrder && (
            <Card className="space-y-2">
              {form.items.map((l, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_8rem_8rem_auto_auto]">
                  <Field label={`Item ${i + 1}`} htmlFor={`item-${i}`}>
                    <RefSelect id={`item-${i}`} endpoint="/masters/items" value={l.itemId} searchable label={(r: { id: string; code: string; name: string }) => `${r.code} · ${r.name}`}
                      current={ch?.lines.find((x) => x.item.id === l.itemId)?.item} onChange={(v) => set('items', form.items.map((x, j) => (j === i ? { ...x, itemId: v ?? '' } : x)))} />
                  </Field>
                  <Field label="Qty" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => set('items', form.items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></Field>
                  <Field label="Rate" htmlFor={`rate-${i}`} hint="Blank: sales rate"><Input id={`rate-${i}`} type="number" min={0} step="0.01" value={l.rate} onChange={(e) => set('items', form.items.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} /></Field>
                  <Field label="From godown" htmlFor={`godown-${i}`}>
                    <GodownPick id={`godown-${i}`} places={places.data} itemId={l.itemId} value={l} onChange={(v) => set('items', form.items.map((x, j) => (j === i ? { ...x, ...v } : x)))} />
                  </Field>
                  <Button type="button" variant="ghost" size="sm" disabled={form.items.length < 2} onClick={() => set('items', form.items.filter((_, j) => j !== i))}>Remove</Button>
                </div>
              ))}
              <Button type="button" variant="secondary" size="sm" onClick={() => set('items', [...form.items, { itemId: '', qty: '', rate: '', ...NO_PLACE }])}>Add line</Button>
            </Card>
          )}
          {ch?.reason && <Alert tone="info">Rejected: {ch.reason}</Alert>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !body.lines.length || (!againstOrder && !form.partyId)}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to="/dispatch/challans"><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      ) : null}
      {ch && <Record ch={ch} />}
      {ch && <ChallanReceive key={`back-${ch.rowVersion}`} ch={ch} />}
      {ch && ch.status !== 'CN' && <div className="mt-4 max-w-6xl"><SerialEditor key={ch.rowVersion} path={`/dispatch/challans/${ch.id}`} doc={ch} lines={ch.lines} onSaved={done} /></div>}
    </>
  );
}

function Actions({ ch, onDone }: { ch: Challan; onDone: (r: Challan) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<ChallanAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: ChallanAct) => api<Challan>(`/dispatch/challans/${ch.id}/${a}`, { method: 'POST', json: { rowVersion: ch.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = challanActions(user, ch.status, !!ch.liveInvoice);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => (CHALLAN_REASON_ACTIONS.includes(a) ? setAsking(a) : act.mutate(a))}>{CHALLAN_ACT_LABEL[a]}</Button>)}
        {ch.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{ch.approvalStep ? ` (step ${ch.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{CHALLAN_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ ch }: { ch: Challan }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Challan no">{ch.docNo ?? 'Given on approval'}</Info>
        <Info label="Date">{formatDate(ch.docDate)}</Info>
        <Info label="Order">{ch.order ? <Link className="underline" to={`/orders/${ch.order.id}`}>{ch.order.docNo}</Link> : '—'}</Info>
        <Info label="Invoice">{ch.liveInvoice ? <Link className="underline" to={`/dispatch/invoices/${ch.liveInvoice.id}`}>{ch.liveInvoice.docNo ?? 'Draft'} <InvoiceStatusBadge status={ch.liveInvoice.status} /></Link> : '—'}</Info>
        <Info label="Transport">{[ch.transporterName, ch.vehicleNo, ch.lrNo && `LR ${ch.lrNo}`].filter(Boolean).join(' · ') || '—'}</Info>
        {ch.expectedReturnDate && <Info label="Expected back">{formatDate(ch.expectedReturnDate)}; returned {ch.lines.reduce((s, l) => s + (l.returned ?? 0), 0)} of {formatNumber(ch.totalQty)}</Info>}
        <Info label="E-way bill">{ch.ewayNo ?? '—'}</Info>
        <Info label="Submitted by">{ch.enteredByName ?? '—'}</Info>
        <Info label="Issued by">{ch.authByName ? `${ch.authByName}, ${formatDateTime(ch.authAt)}` : '—'}</Info>
        {ch.reason && <Info label={ch.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{ch.reason}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Godown</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Value</th><th className="px-3 py-2">Serials</th></tr>
          </thead>
          <tbody>
            {ch.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">{l.item.code}: {l.item.name}</td>
                <td className="px-3 py-2">{l.godown ? `${l.godown.code}${l.location ? ` / ${l.location.code}` : ''}` : 'By godown code'}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right">{formatINR(l.rate)}</td>
                <td className="px-3 py-2 text-right">{formatINR(l.amount)}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.serials.join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
