import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import {
  advanceAmount, BUSINESS_TERM_TYPES, PLAN_DATE_FIELDS, PlanDateField, DEFAULT_ORDER_TERMS, effectiveTaxCategory, lineTaxTotals, ORDER_REASON_ACTIONS, ORDER_TYPES, OrderAction, orderActionRefusal, OrderType, proformaFromOrderRefusal,
} from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Item, Order, StockBlockRow } from '@/lib/types';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { OrderStatusBadge, orderTypeName } from './ordersUi';
import { OrderBomBadge, ProdStatusBadge } from '../production/productionUi';
import { TaxCategoryText } from '../dispatch/dispatchUi';

interface LineForm { itemId: string | null; item?: Pick<Item, 'id' | 'code' | 'name'> & { gst?: number; unit?: string; taxCategory?: string | null }; qty: string; listRate: string; discPct: string; description: string; remarks: string; costPrice: string }
interface OrderForm {
  docDate: string; deliveryDate: string; partyId: string | null; invoiceToId: string | null; deliveryAddress: string; invoiceAddress: string;
  poNo: string; poDate: string; orderType: string; dispatchRemarks: string; paymentTermId: string | null; advancePct: string; creditDays: string;
  notes: string; terms: { term: string; text: string }[]; lines: LineForm[];
}

const today = () => new Date().toISOString().slice(0, 10);
const emptyLine = (): LineForm => ({ itemId: null, qty: '1', listRate: '', discPct: '0', description: '', remarks: '', costPrice: '' });
const emptyForm = (): OrderForm => ({
  docDate: today(), deliveryDate: '', partyId: null, invoiceToId: null, deliveryAddress: '', invoiceAddress: '', poNo: '', poDate: '', orderType: 'PR_STD',
  dispatchRemarks: '', paymentTermId: null, advancePct: '', creditDays: '', notes: '', terms: DEFAULT_ORDER_TERMS.map((term) => ({ term, text: '' })), lines: [emptyLine()],
});
const d10 = (s: string | null | undefined) => s?.slice(0, 10) ?? '';
const fromOrder = (o: Order): OrderForm => ({
  docDate: d10(o.docDate), deliveryDate: d10(o.deliveryDate), partyId: o.partyId, invoiceToId: o.invoiceToId, deliveryAddress: o.deliveryAddress ?? '', invoiceAddress: o.invoiceAddress ?? '',
  poNo: o.poNo ?? '', poDate: d10(o.poDate), orderType: o.orderType, dispatchRemarks: o.dispatchRemarks ?? '', paymentTermId: o.paymentTermId,
  advancePct: String(Number(o.advancePct)), creditDays: String(o.creditDays), notes: o.notes ?? '', terms: o.terms,
  lines: o.lines.map((l) => ({ itemId: l.itemId, item: { ...l.item, gst: Number(l.gstRate), unit: l.uom.code, taxCategory: l.taxCategory }, qty: String(Number(l.qty)), listRate: String(Number(l.listRate)), discPct: String(Number(l.discPct)), description: l.description ?? '', remarks: l.remarks ?? '', costPrice: l.costPrice !== undefined ? String(Number(l.costPrice)) : '' })),
});
const n = (s: string) => (s.trim() === '' ? undefined : Number(s));
const opt = (s: string) => s.trim() || undefined;

/** Body for the API: blanks left out, numbers as numbers; the cost price only when this role may see it. */
function toBody(f: OrderForm, showCost: boolean) {
  return {
    docDate: f.docDate, deliveryDate: f.deliveryDate, partyId: f.partyId, invoiceToId: f.invoiceToId ?? undefined, deliveryAddress: opt(f.deliveryAddress), invoiceAddress: opt(f.invoiceAddress),
    poNo: f.poNo.trim(), poDate: f.poDate, orderType: f.orderType, dispatchRemarks: opt(f.dispatchRemarks), paymentTermId: f.paymentTermId ?? undefined,
    advancePct: n(f.advancePct), creditDays: n(f.creditDays), notes: opt(f.notes), terms: f.terms.filter((t) => t.term && t.text.trim()),
    lines: f.lines.filter((l) => l.itemId).map((l) => ({
      itemId: l.itemId, qty: Number(l.qty), listRate: n(l.listRate), discPct: n(l.discPct) ?? 0, description: opt(l.description), remarks: opt(l.remarks),
      ...(showCost && n(l.costPrice) !== undefined ? { costPrice: n(l.costPrice) } : {}),
    })),
  };
}

const stateOf = (o: Order) => ({ status: o.status, draft: o.draft, authBy: o.authBy, clearedAt: o.clearedAt, planningReleasedAt: o.planningReleasedAt });

/**
 * /orders/new and /orders/:id: one full page that is the form while the order may be changed (a draft, a booked
 * order, or one held before approval) and the record view otherwise, with the next steps the status allows: approve,
 * hold, release, cancel, clearance, stock block, split and planning (13: work happens from the record). Reasons and
 * amounts are typed inline, never in a pop-up.
 */
export default function OrderPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['orders', id], queryFn: () => api<Order>(`/orders/${id}`), enabled: !isNew });
  const o = doc.data;
  const canEdit = can(user, `ord.order.${isNew ? 'create' : 'edit'}`);
  const editable = isNew ? canEdit : !!o && canEdit && !orderActionRefusal(stateOf(o), 'edit');
  const showCost = !isHidden(user, 'cost_price');
  const [form, setForm] = useState<OrderForm>(emptyForm);
  useEffect(() => { if (o) setForm(fromOrder(o)); }, [o]);

  const done = async (r: Order) => {
    qc.setQueryData(['orders', r.id], r);
    await qc.invalidateQueries({ queryKey: ['orders'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id || q.queryKey.length > 2 });
    if (isNew) navigate(`/orders/${r.id}`, { replace: true });
  };
  const save = useMutation({
    mutationFn: () => api<Order>(isNew ? '/orders' : `/orders/${id}`, { method: isNew ? 'POST' : 'PUT', json: { ...toBody(form, showCost), ...(o ? { rowVersion: o.rowVersion } : {}) } }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  const title = isNew ? 'New order' : `Order ${o!.docNo}${o!.revision ? ` R${o!.revision}` : ''}`;
  return (
    <>
      <PageHeader title={title} description={o ? `${o.party.name} · ${o.branch.name} · ${formatDate(o.docDate)}` : 'Customer, PO, items, terms and delivery; numbered when saved and sent for approval'}
        actions={o && <><span className="flex items-center gap-2"><OrderStatusBadge status={o.status} draft={o.draft} />{o.clearedAt && <span className="text-xs text-green-700">Cleared {formatDate(o.clearedAt)}</span>}</span><PrintButton doc="orders" id={o.id} /></>} />
      {o && <Actions order={o} onDone={done} />}
      {editable
        ? <EditForm form={form} setForm={setForm} order={o} showCost={showCost} saving={save.isPending} error={save.error} onSave={() => save.mutate()} />
        : o && <RecordView order={o} onDone={done} />}
    </>
  );
}

// ---------------------------------------------------------------- actions

type StatusAction = Extract<OrderAction, 'book' | 'approve' | 'hold' | 'release' | 'cancel' | 'finish' | 'plan'>;
const LABEL: Record<StatusAction, string> = { book: 'Book order', approve: 'Approve', hold: 'Put on hold', release: 'Release hold', cancel: 'Cancel order', finish: 'Finish', plan: 'Move to planning' };
const PERM: Record<StatusAction, string> = { book: 'ord.order.edit', approve: 'ord.order.approve', hold: 'ord.order.edit', release: 'ord.order.edit', cancel: 'ord.order.cancel', finish: 'ord.order.edit', plan: 'ord.plan.edit' };

function Actions({ order, onDone }: { order: Order; onDone: (r: Order) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<StatusAction | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: StatusAction) => api<Order>(`/orders/${order.id}/${a}`, { method: 'POST', json: { rowVersion: order.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const navigate = useNavigate();
  // 01 #39: an advance-payment customer gets a proforma from the order, numbered and approved like one from a quotation.
  const proforma = useMutation({
    mutationFn: () => api<{ id: string }>(`/sales/proformas/from-order/${order.id}`, { method: 'POST', json: {} }),
    onSuccess: (p) => navigate(`/sales/proformas/${p.id}`),
  });
  const canProforma = !order.draft && can(user, 'sal.proforma.create') && !proformaFromOrderRefusal({ status: order.status, creditDays: order.creditDays, advancePct: Number(order.advancePct) });
  const available = (Object.keys(LABEL) as StatusAction[]).filter((a) => !orderActionRefusal(stateOf(order), a) && can(user, PERM[a]));
  if (!available.length && !canProforma) return null;
  const run = (a: StatusAction) => (ORDER_REASON_ACTIONS.includes(a) ? (setAsking(a), setReason('')) : act.mutate(a));
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'hold' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => run(a)}>{LABEL[a]}</Button>)}
        {canProforma && <Button size="sm" variant="secondary" disabled={proforma.isPending} onClick={() => proforma.mutate()}>Raise proforma</Button>}
        {order.draft && <span className="text-xs text-muted-foreground">Made from quotation {order.quotation?.docNo}. Check it, enter the customer PO and delivery date, then book it.</span>}
        {!order.draft && (order.status === 'B' || (order.status === 'H' && !order.authBy)) && <span className="text-xs text-muted-foreground">Waiting for approval{order.approvalStep ? ` (step ${order.approvalStep})` : ''}; the person who entered it cannot approve it.</span>}
        {order.status === 'H' && order.authBy && <span className="text-xs text-muted-foreground">Held after approval. A change now is saved as a new revision and needs approval (and clearance) again.</span>}
        {order.status === 'A' && !order.clearedAt && <span className="text-xs text-muted-foreground">Order control must clear it before it moves to planning.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error ?? proforma.error} />
    </Card>
  );
}

// ---------------------------------------------------------------- record view

const Info = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><div className="text-xs text-muted-foreground">{label}</div><div>{children}</div></div>
);

function RecordView({ order: o, onDone }: { order: Order; onDone: (r: Order) => void }) {
  const showCost = o.lines.some((l) => l.costPrice !== undefined);
  const showMargin = o.lines.some((l) => l.margin !== undefined && l.margin !== null);
  return (
    <div className="max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Customer">{o.party.name} <span className="font-mono text-xs text-muted-foreground">{o.party.gstin ?? o.party.code}</span></Info>
        <Info label="Invoice to">{o.invoiceTo?.name ?? o.party.name}</Info>
        {o.freeReplacement && <Info label="Free replacement request"><Link className="underline" to={`/service/free-replacements/${o.freeReplacement.id}`}>{o.freeReplacement.docNo}</Link></Info>}
        <Info label="Customer PO">{[o.poNo, o.poDate && formatDate(o.poDate)].filter(Boolean).join(', ') || '—'}</Info>
        <Info label="Delivery date">{o.deliveryDate ? formatDate(o.deliveryDate) : '—'}</Info>
        <Info label="Order type">{orderTypeName(o.orderType)}</Info>
        <Info label="Payment terms">{o.paymentTerm ? `${o.paymentTerm.code}: ${o.paymentTerm.name}` : '—'}</Info>
        <Info label="Advance">{formatNumber(o.advancePct)}% = {formatINR(o.advanceAmount)}</Info>
        <Info label="Credit days">{o.creditDays}</Info>
        <Info label="Delivery address">{o.deliveryAddress || '—'}</Info>
        <Info label="Invoice address">{o.invoiceAddress || '—'}</Info>
        <Info label="Dispatch remarks">{o.dispatchRemarks || '—'}</Info>
        <Info label="Order by">{[o.orderBy?.fullName, o.orderBy2?.fullName].filter(Boolean).join(' · ') || '—'}</Info>
        <Info label="Entered by">{o.enteredByName ?? '—'}</Info>
        <Info label="Authorised by">{o.authByName ? `${o.authByName}, ${formatDateTime(o.authAt)}` : '—'}</Info>
        {o.reason && <Info label={o.status === 'X' ? 'Cancelled because' : 'Held because'}>{o.reason}</Info>}
        {o.quotation && <Info label="Quotation"><Link className="underline" to={`/sales/quotations/${o.quotation.id}`}>{o.quotation.docNo}</Link></Info>}
        {o.parent && <Info label="Split from"><Link className="underline" to={`/orders/${o.parent.id}`}>{o.parent.docNo}</Link></Info>}
        {!!o.children.length && <Info label="Split orders">{o.children.map((c) => <Link key={c.id} className="mr-2 underline" to={`/orders/${c.id}`}>{c.docNo}</Link>)}</Info>}
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2">Tax category</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">List rate</th><th className="px-3 py-2 text-right">Disc %</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">GST %</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2 text-right">Blocked</th>{showCost && <th className="px-3 py-2 text-right">Cost</th>}{showMargin && <th className="px-3 py-2 text-right">Margin</th>}</tr>
          </thead>
          <tbody>
            {o.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2"><div className="font-medium">{l.item.name}</div><div className="font-mono text-xs text-muted-foreground">{l.item.code}{l.description ? ` · ${l.description}` : ''}{l.remarks ? ` · ${l.remarks}` : ''}</div></td>
                <td className="px-3 py-2 font-mono text-xs">{l.hsn.code}</td>
                <td className="px-3 py-2"><TaxCategoryText category={l.taxCategory} /></td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.listRate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.discPct)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.rate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.gstRate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.amount)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.blocked)}</td>
                {showCost && <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.costPrice)}</td>}
                {showMargin && <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.margin ?? null)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="space-y-2 text-sm">
          <h2 className="text-sm font-semibold">Business terms</h2>
          {o.terms.length ? o.terms.map((t, i) => <div key={i}><span className="font-medium">{t.term}:</span> {t.text}</div>) : <p className="text-muted-foreground">None</p>}
          {o.notes && <p className="whitespace-pre-wrap border-t border-border pt-2">{o.notes}</p>}
        </Card>
        <TaxPanel order={o} />
        <Totals order={o} />
      </div>

      <Clearance order={o} onDone={onDone} />
      <Planning order={o} onDone={onDone} />
      <BomAndProduction order={o} />
      <StockBlock order={o} onDone={onDone} />
      <Split order={o} onDone={onDone} />
      {!!o.revisions.length && (
        <Card className="space-y-1 text-sm">
          <h2 className="text-sm font-semibold">Revision history</h2>
          {o.revisions.map((r) => <div key={r.revision}>R{r.revision}: {formatINR(r.grandTotal)} · changed {formatDateTime(r.at)}</div>)}
        </Card>
      )}
    </div>
  );
}

function TaxPanel({ order }: { order: Order }) {
  return (
    <Card className="space-y-1 text-sm">
      <h2 className="text-sm font-semibold">Tax</h2>
      {order.taxPanel.length ? order.taxPanel.map((t) => (
        <div key={`${t.title}${t.rate}`} className="flex justify-between"><span>{t.title} {formatNumber(t.rate)}%</span><span className="tabular-nums">{formatINR(t.amount)}</span></div>
      )) : <p className="text-muted-foreground">No tax</p>}
      <p className="pt-1 text-xs text-muted-foreground">{order.intraState ? 'Same state: CGST and SGST' : 'Other state: IGST'}, at the HSN rate in force on the order date.</p>
    </Card>
  );
}

function Totals({ order }: { order: Pick<Order, 'subTotal' | 'discountTotal' | 'taxableTotal' | 'nonTaxableTotal' | 'taxTotal' | 'grandTotal' | 'totalQty'> }) {
  const row = (label: string, v: string | number, strong = false) => (
    <div className={`flex justify-between ${strong ? 'border-t border-border pt-2 text-base font-semibold' : ''}`}><span>{label}</span><span className="tabular-nums">{formatINR(v)}</span></div>
  );
  return (
    <Card className="space-y-1 text-sm">
      <div className="flex justify-between"><span>Total quantity</span><span className="tabular-nums">{formatNumber(order.totalQty)}</span></div>
      {row('Sub total', order.subTotal)}{row('Discount', order.discountTotal)}{row('Taxable', order.taxableTotal)}{Number(order.nonTaxableTotal) !== 0 && row('Nil rated, exempt, non-GST and zero-rated', order.nonTaxableTotal)}{row('Tax', order.taxTotal)}{row('Total', order.grandTotal, true)}
    </Card>
  );
}

/** Order Clearance (gate 1): order control confirms terms and advance and records the confirmed amount. */
function Clearance({ order: o, onDone }: { order: Order; onDone: (r: Order) => void }) {
  const { user } = useAuth();
  const [confirmed, setConfirmed] = useState(false);
  const [advance, setAdvance] = useState(String(Number(o.advanceAmount)));
  const [amount, setAmount] = useState(String(Number(o.grandTotal)));
  const [remarks, setRemarks] = useState('');
  const clear = useMutation({
    mutationFn: () => api<Order>(`/orders/${o.id}/clear`, { method: 'POST', json: { rowVersion: o.rowVersion, paymentTermsConfirmed: confirmed, advanceReceived: Number(advance) || 0, confirmedAmount: Number(amount) || 0, remarks: opt(remarks) } }),
    onSuccess: onDone,
  });
  if (o.clearedAt) {
    return (
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <h2 className="text-sm font-semibold sm:col-span-4">Order clearance</h2>
        <Info label="Cleared by">{o.clearedByName}, {formatDateTime(o.clearedAt)}</Info>
        <Info label="Confirmed amount">{formatINR(o.confirmedAmount)}</Info>
        <Info label="Advance received">{formatINR(o.advanceReceived)} of {formatINR(o.advanceAmount)}</Info>
        <Info label="Planning">{o.planningReleasedAt ? `Moved ${formatDateTime(o.planningReleasedAt)} by ${o.planningReleasedByName}` : 'Not yet'}</Info>
        {o.clearanceRemarks && <Info label="Remarks">{o.clearanceRemarks}</Info>}
      </Card>
    );
  }
  if (orderActionRefusal(stateOf(o), 'clear') || !can(user, 'ord.clearance.create')) return null;
  return (
    <Card>
      <form className="grid items-end gap-3 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); clear.mutate(); }}>
        <h2 className="text-sm font-semibold sm:col-span-4">Order clearance</h2>
        <label className="flex items-center gap-2 text-sm sm:col-span-4"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Payment terms confirmed with the customer ({o.paymentTerm?.name ?? 'no payment term'}; {o.creditDays} credit days)</label>
        <Field label={`Advance received (₹; asked ${formatINR(o.advanceAmount)})`} htmlFor="advanceReceived"><Input id="advanceReceived" type="number" min={0} step="0.01" value={advance} onChange={(e) => setAdvance(e.target.value)} /></Field>
        <Field label="Confirmed amount (₹)" htmlFor="confirmedAmount"><Input id="confirmedAmount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Remarks" htmlFor="clearanceRemarks"><Input id="clearanceRemarks" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
        <Button type="submit" disabled={clear.isPending}>Clear order</Button>
        <div className="sm:col-span-4"><SaveError error={clear.error} /></div>
      </form>
    </Card>
  );
}

/** Order Stock Block: reserve free stock for lines; release a block with a reason. */
function StockBlock({ order: o, onDone }: { order: Order; onDone: (r: Order) => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [releasing, setReleasing] = useState<StockBlockRow | null>(null);
  const [reason, setReason] = useState('');
  const canBlock = !orderActionRefusal(stateOf(o), 'block') && can(user, 'ord.stock_block.create');
  const block = useMutation({
    mutationFn: () => api<Order>(`/orders/${o.id}/stock-blocks`, { method: 'POST', json: { rowVersion: o.rowVersion, lines: Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([lineId, v]) => ({ lineId, qty: Number(v) })) } }),
    onSuccess: (r) => { setQty({}); onDone(r); },
  });
  const release = useMutation({
    mutationFn: (b: StockBlockRow) => api(`/orders/stock-blocks/${b.id}/release`, { method: 'POST', json: { rowVersion: b.rowVersion, reason: reason.trim() } }),
    onSuccess: async () => { setReleasing(null); setReason(''); onDone(await qc.fetchQuery({ queryKey: ['orders', o.id, 'fresh'], queryFn: () => api<Order>(`/orders/${o.id}`), staleTime: 0 })); },
  });
  if (!canBlock && !o.stockBlocks.length) return null;
  return (
    <Card className="space-y-3 text-sm">
      <h2 className="text-sm font-semibold">Stock block</h2>
      {canBlock && (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); block.mutate(); }}>
          <p className="text-xs text-muted-foreground">Free stock comes from the stores ledger (Phase 3); until it exists no stock is free to block.</p>
          {o.lines.map((l) => (
            <div key={l.id} className="flex flex-wrap items-end gap-3">
              <span className="w-64">{l.seq}. {l.item.code}: still needs {formatNumber(l.pendingToBlock)}, free {formatNumber(l.available)}</span>
              <Field label={`Block for line ${l.seq}`} htmlFor={`block-${l.id}`}><Input id={`block-${l.id}`} type="number" min={0} step="0.0001" className="w-32" value={qty[l.id] ?? ''} disabled={!l.pendingToBlock} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} /></Field>
            </div>
          ))}
          <Button type="submit" size="sm" disabled={block.isPending || !Object.values(qty).some((v) => Number(v) > 0)}>Block stock</Button>
          <SaveError error={block.error} />
        </form>
      )}
      {!!o.stockBlocks.length && (
        <table className="w-full">
          <thead className="text-left text-xs text-muted-foreground"><tr><th>Line</th><th>Item</th><th className="text-right">Qty</th><th>Status</th><th>By</th><th /></tr></thead>
          <tbody>
            {o.stockBlocks.map((b) => (
              <tr key={b.id} className="border-t border-border">
                <td>{b.line.seq}</td><td>{b.item.code}</td><td className="text-right tabular-nums">{formatNumber(b.qty)}</td>
                <td>{b.status === 'ACTIVE' ? 'Blocked' : `Released: ${b.releaseReason}`}</td><td>{b.blockedByName ?? '—'}</td>
                <td className="text-right">{b.status === 'ACTIVE' && can(user, 'ord.stock_block.edit') && <Button size="sm" variant="ghost" onClick={() => { setReleasing(b); setReason(''); }}>Release</Button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {releasing && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); release.mutate(releasing); }}>
          <Field label="Reason to release" htmlFor="releaseReason" className="min-w-72 flex-1"><Input id="releaseReason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={release.isPending || !reason.trim()}>Release block</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setReleasing(null)}>Back</Button>
        </form>
      )}
      <SaveError error={release.error} />
    </Card>
  );
}

/** Split: move quantities to a linked child order under the same number (before clearance). */
function Split({ order: o, onDone }: { order: Order; onDone: (r: Order) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<string, string>>({});
  const split = useMutation({
    mutationFn: () => api<Order>(`/orders/${o.id}/split`, { method: 'POST', json: { rowVersion: o.rowVersion, lines: Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([lineId, v]) => ({ lineId, qty: Number(v) })) } }),
    onSuccess: (r) => { setOpen(false); setQty({}); onDone(r); },
  });
  if (orderActionRefusal(stateOf(o), 'split') || !can(user, 'ord.order.edit')) return null;
  if (!open) return <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>Split order</Button>;
  return (
    <Card>
      <form className="space-y-2 text-sm" onSubmit={(e) => { e.preventDefault(); split.mutate(); }}>
        <h2 className="text-sm font-semibold">Split order</h2>
        <p className="text-xs text-muted-foreground">The quantities below move to a new linked order numbered {o.docNo}-n, with the same customer, PO and terms. Blocks on moved lines are released.</p>
        {o.lines.map((l) => (
          <Field key={l.id} label={`Move from line ${l.seq} (${l.item.code}, ${formatNumber(l.qty)} ordered)`} htmlFor={`split-${l.id}`}>
            <Input id={`split-${l.id}`} type="number" min={0} step="0.0001" className="w-32" value={qty[l.id] ?? ''} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
          </Field>
        ))}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={split.isPending || !Object.values(qty).some((v) => Number(v) > 0)}>Split</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
        </div>
        <SaveError error={split.error} />
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------- form

function EditForm({ form, setForm, order, showCost, saving, error, onSave }: {
  form: OrderForm; setForm: (f: OrderForm | ((f: OrderForm) => OrderForm)) => void; order?: Order; showCost: boolean; saving: boolean; error: unknown; onSave: () => void;
}) {
  const set = <K extends keyof OrderForm>(k: K, v: OrderForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i: number, patch: Partial<LineForm>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  // Preview only: the server works out the final figures (GST rate on the date, CGST/SGST or IGST by state).
  const preview = useMemo(() => lineTaxTotals(form.lines.filter((l) => l.itemId && Number(l.qty) > 0).map((l) => ({ qty: Number(l.qty), listRate: Number(l.listRate) || 0, discPct: Number(l.discPct) || 0, gstRate: l.item?.gst ?? 0, taxCategory: l.item?.taxCategory })), true), [form.lines]);
  const ready = form.partyId && form.poNo.trim() && form.poDate && form.deliveryDate && form.lines.some((l) => l.itemId && Number(l.qty) > 0);

  return (
    <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(); }} noValidate>
      <SaveError error={error} />
      {order && !order.draft && <Alert tone="info">Saving a change to a booked order keeps the current version as revision R{order.revision} and sends the order for approval again.</Alert>}
      <Card className="grid gap-4 sm:grid-cols-4">
        <Field label="Customer (approved)" htmlFor="partyId" className="sm:col-span-2">
          <RefSelect id="partyId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.partyId} disabled={!!order?.parent}
            onChange={(v) => set('partyId', v)} allowEmpty emptyLabel="Choose…" current={order?.party ?? null} label={(p: { code: string; name: string }) => `${p.name} (${p.code})`} />
        </Field>
        <Field label="Invoice to (if another party)" htmlFor="invoiceToId" className="sm:col-span-2">
          <RefSelect id="invoiceToId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.invoiceToId}
            onChange={(v) => set('invoiceToId', v)} allowEmpty emptyLabel="Same as customer" current={order?.invoiceTo ?? null} label={(p: { code: string; name: string }) => `${p.name} (${p.code})`} />
        </Field>
        <Field label="Order date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
        <Field label="Delivery date" htmlFor="deliveryDate"><Input id="deliveryDate" type="date" value={form.deliveryDate} onChange={(e) => set('deliveryDate', e.target.value)} /></Field>
        <Field label="Customer PO no." htmlFor="poNo"><Input id="poNo" maxLength={60} value={form.poNo} onChange={(e) => set('poNo', e.target.value)} /></Field>
        <Field label="PO date" htmlFor="poDate"><Input id="poDate" type="date" value={form.poDate} onChange={(e) => set('poDate', e.target.value)} /></Field>
        <Field label="Order type" htmlFor="orderType" className="sm:col-span-2">
          <Select id="orderType" value={form.orderType} onChange={(e) => set('orderType', e.target.value)}>
            {(Object.keys(ORDER_TYPES) as OrderType[]).map((k) => <option key={k} value={k}>{ORDER_TYPES[k].group}: {ORDER_TYPES[k].name}</option>)}
          </Select>
        </Field>
        <Field label="Payment terms" htmlFor="paymentTermId" className="sm:col-span-2">
          <RefSelect id="paymentTermId" endpoint="/masters/payment-terms" value={form.paymentTermId} onChange={(v) => setForm((f) => ({ ...f, paymentTermId: v, advancePct: '', creditDays: '' }))} allowEmpty emptyLabel="None"
            current={order?.paymentTerm ?? null} label={(t: { code: string; name: string }) => `${t.code}: ${t.name}`} />
        </Field>
        <Field label="Advance % (blank: from the payment term)" htmlFor="advancePct"><Input id="advancePct" type="number" min={0} max={100} step="0.01" value={form.advancePct} onChange={(e) => set('advancePct', e.target.value)} /></Field>
        <Field label="Credit days (blank: from the payment term)" htmlFor="creditDays"><Input id="creditDays" type="number" min={0} value={form.creditDays} onChange={(e) => set('creditDays', e.target.value)} /></Field>
        <Field label="Delivery address" htmlFor="deliveryAddress" className="sm:col-span-2"><Input id="deliveryAddress" maxLength={500} value={form.deliveryAddress} onChange={(e) => set('deliveryAddress', e.target.value)} /></Field>
        <Field label="Invoice address" htmlFor="invoiceAddress" className="sm:col-span-2"><Input id="invoiceAddress" maxLength={500} value={form.invoiceAddress} onChange={(e) => set('invoiceAddress', e.target.value)} /></Field>
        <Field label="Dispatch remarks" htmlFor="dispatchRemarks" className="sm:col-span-2"><Input id="dispatchRemarks" maxLength={500} value={form.dispatchRemarks} onChange={(e) => set('dispatchRemarks', e.target.value)} /></Field>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-sm font-semibold">Items</h2>
        <p className="text-xs text-muted-foreground">Approved items only. Unit, HSN and the GST rate in force on the order date come from the item master when you save.</p>
        {form.lines.map((l, i) => (
          <div key={i} className="grid items-end gap-2 border-t border-border pt-3 sm:grid-cols-12">
            <Field label={`Item ${i + 1}`} htmlFor={`item-${i}`} className="sm:col-span-4">
              <RefSelect id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} allowEmpty emptyLabel="Choose…"
                current={l.item ?? null} label={(x: { code: string; name: string }) => `${x.code}: ${x.name}`}
                onChange={(v, row) => {
                  const it = row as Item | undefined;
                  setLine(i, { itemId: v, item: it ? { id: it.id, code: it.code, name: it.name, gst: it.hsn ? Number(it.hsn.tax.rate) : 0, unit: it.uom.code, taxCategory: effectiveTaxCategory(it.hsn?.taxCategory, it.taxCategory) } : undefined, listRate: it ? String(Number(it.salesRate)) : l.listRate });
                }} />
            </Field>
            <Field label={`Qty${l.item?.unit ? ` (${l.item.unit})` : ''}`} htmlFor={`qty-${i}`} className="sm:col-span-1"><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
            <Field label="List rate (₹)" htmlFor={`rate-${i}`} className="sm:col-span-2"><Input id={`rate-${i}`} type="number" min={0} step="0.0001" value={l.listRate} onChange={(e) => setLine(i, { listRate: e.target.value })} /></Field>
            <Field label="Disc %" htmlFor={`disc-${i}`} className="sm:col-span-1"><Input id={`disc-${i}`} type="number" min={0} max={100} step="0.01" value={l.discPct} onChange={(e) => setLine(i, { discPct: e.target.value })} /></Field>
            {showCost && <Field label="Cost (₹)" htmlFor={`cost-${i}`} className="sm:col-span-2"><Input id={`cost-${i}`} type="number" min={0} step="0.0001" placeholder="item" value={l.costPrice} onChange={(e) => setLine(i, { costPrice: e.target.value })} /></Field>}
            <div className={`flex items-center justify-end gap-2 pb-2 text-sm tabular-nums ${showCost ? 'sm:col-span-2' : 'sm:col-span-4'}`}>
              <span title="Taxable amount">{formatINR((Number(l.qty) || 0) * (Number(l.listRate) || 0) * (1 - (Number(l.discPct) || 0) / 100))}</span>
              <Button variant="ghost" size="sm" aria-label={`Remove item ${i + 1}`} disabled={form.lines.length === 1} onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <Field label="Description" htmlFor={`desc-${i}`} className="sm:col-span-6"><Input id={`desc-${i}`} maxLength={500} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor={`remarks-${i}`} className="sm:col-span-6"><Input id={`remarks-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
          </div>
        ))}
        <Button variant="secondary" size="sm" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, emptyLine()] }))}><Plus className="h-4 w-4" /> Add item</Button>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold">Business terms</h2>
          {form.terms.map((t, i) => (
            <div key={i} className="flex gap-2">
              <Select aria-label={`Term ${i + 1}`} className="w-56" value={t.term} onChange={(e) => set('terms', form.terms.map((x, j) => (j === i ? { ...x, term: e.target.value } : x)))}>
                {BUSINESS_TERM_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}
              </Select>
              <Input aria-label={`Wording ${i + 1}`} maxLength={500} value={t.text} onChange={(e) => set('terms', form.terms.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              <Button variant="ghost" size="sm" aria-label={`Remove term ${i + 1}`} onClick={() => set('terms', form.terms.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" onClick={() => set('terms', [...form.terms, { term: 'General', text: '' }])}><Plus className="h-4 w-4" /> Add term</Button>
          <Field label="Notes" htmlFor="notes"><Textarea id="notes" rows={3} maxLength={2000} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </Card>
        <Card className="space-y-1 text-sm">
          {[['Sub total', preview.subTotal], ['Discount', preview.discountTotal], ['Taxable', preview.taxableTotal], ...(preview.nonTaxableTotal ? [['Nil rated, exempt, non-GST and zero-rated', preview.nonTaxableTotal]] : []), ['GST', preview.taxTotal]].map(([k, v]) => (
            <div key={k as string} className="flex justify-between"><span>{k}</span><span className="tabular-nums">{formatINR(v)}</span></div>
          ))}
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><span>Total</span><span className="tabular-nums">{formatINR(preview.grandTotal)}</span></div>
          {form.advancePct && <div className="flex justify-between text-xs text-muted-foreground"><span>Advance {form.advancePct}%</span><span>{formatINR(advanceAmount(preview.grandTotal, Number(form.advancePct) || 0))}</span></div>}
          <p className="pt-1 text-xs text-muted-foreground">Preview at today&apos;s item GST rates. Saved figures use the rate in force on the order date and IGST for a customer in another state.</p>
        </Card>
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || !ready}>{saving ? 'Saving…' : order ? 'Save changes' : 'Save and send for approval'}</Button>
        <Link to="/orders"><Button variant="secondary">Back to list</Button></Link>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- planning and production (Phase 2c)

const PLAN_LABEL: Record<PlanDateField, string> = {
  designStart: 'Design start', designEnd: 'Design end', purchaseStart: 'Purchase start', purchaseEnd: 'Purchase end', productionStart: 'Production start', productionEnd: 'Production end',
};

/** Production Planning on the order: design, purchase and production dates, once the order is in planning. */
function Planning({ order: o, onDone }: { order: Order; onDone: (r: Order) => void }) {
  const { user } = useAuth();
  const [dates, setDates] = useState<Record<PlanDateField, string>>(() => Object.fromEntries(PLAN_DATE_FIELDS.map((k) => [k, d10(o[k])])) as Record<PlanDateField, string>);
  useEffect(() => { setDates(Object.fromEntries(PLAN_DATE_FIELDS.map((k) => [k, d10(o[k])])) as Record<PlanDateField, string>); }, [o]);
  const save = useMutation({
    mutationFn: () => api<Order>(`/orders/${o.id}/plan-dates`, { method: 'PUT', json: { rowVersion: o.rowVersion, ...Object.fromEntries(PLAN_DATE_FIELDS.map((k) => [k, dates[k] || null])) } }),
    onSuccess: onDone,
  });
  if (!o.planningReleasedAt) return null;
  const editable = can(user, 'ord.plan.edit') && ['A', 'PE', 'H'].includes(o.status);
  return (
    <Card>
      <form className="grid items-end gap-3 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <h2 className="text-sm font-semibold sm:col-span-6">Production planning</h2>
        {PLAN_DATE_FIELDS.map((k) => (
          <Field key={k} label={PLAN_LABEL[k]} htmlFor={k}>
            {editable ? <Input id={k} type="date" value={dates[k]} onChange={(e) => setDates((d) => ({ ...d, [k]: e.target.value }))} /> : <div className="text-sm">{o[k] ? formatDate(o[k]!) : '—'}</div>}
          </Field>
        ))}
        {editable && <div className="sm:col-span-6"><Button type="submit" size="sm" disabled={save.isPending}>Save planning dates</Button></div>}
        <div className="sm:col-span-6"><SaveError error={save.error} /></div>
      </form>
    </Card>
  );
}

/** The order's BOM status (red when none) and its production orders, with links for Design and Production. */
function BomAndProduction({ order: o }: { order: Order }) {
  const { user } = useAuth();
  if (!['A', 'H', 'PE', 'E', 'F'].includes(o.status)) return null;
  const canRaise = can(user, 'prd.order.create') && !!o.clearedAt && !!o.planningReleasedAt && (o.status === 'A' || o.status === 'PE');
  return (
    <Card className="space-y-2 text-sm">
      <h2 className="text-sm font-semibold">BOM and production</h2>
      <div className="flex flex-wrap items-center gap-3">
        <OrderBomBadge status={o.bomStatus} />
        {can(user, 'prd.order_bom.view') && <Link className="underline" to={`/production/order-boms/${o.id}`}>Open the order BOM</Link>}
        {canRaise && <Link className="underline" to={`/production/orders/new?orderId=${o.id}`}>New production order</Link>}
        {!o.clearedAt && <span className="text-xs text-muted-foreground">A production order needs the order cleared and in planning.</span>}
      </div>
      {o.prodOrders.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-2">
          <Link className="font-mono text-xs underline" to={`/production/orders/${p.id}`}>{p.docNo}</Link>
          <span>{p.item.code}: {formatNumber(p.completedQty)} / {formatNumber(p.qty)}</span>
          <ProdStatusBadge status={p.status} started={Number(p.completedQty) > 0} />
        </div>
      ))}
    </Card>
  );
}
