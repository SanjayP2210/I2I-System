import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FR_STATUS_LABEL, FR_TYPES, FrType, ORDER_STATUSES, OrderStatus } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { ActionBar } from '../quality/ActionBar';
import { WarrantyBadge } from './WarrantyRegister';
import { InvoiceGoodsCard, InvoicePick, LineTable, useInvoiceGoods } from './aftersalesUi';
import { emptyFr, FLOW_ACT_LABEL, flowActions, flowEditable, FreeReplacement, frFormError, FrForm, frLineOf, FrLineForm, frPayload, frValue, Ref, toFrForm } from './aftersalesForm';
import type { ServiceRequest } from './serviceForm';

const PATH = '/service/free-replacements';
const PERM = 'ser.free_replacement';
const today = () => new Date().toISOString().slice(0, 10);

/**
 * /service/free-replacements/new and /:id (12 Sales 5.1): pick the invoice the goods were billed on, add the faulty
 * serial numbers or items with their warranty on the request date, submit; the approval (another user) makes the
 * free-replacement order, which is then dispatched and invoiced on the FOC series with no payment step.
 */
export default function FreeReplacementPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['free-replacement', id], queryFn: () => api<FreeReplacement>(`${PATH}/${id}`), enabled: !!id });
  const d = doc.data;
  const fromRequest = id ? null : params.get('serviceRequestId');
  const request = useQuery({ queryKey: ['service-request', fromRequest], queryFn: () => api<ServiceRequest>(`/service/requests/${fromRequest}`), enabled: !!fromRequest });
  const editable = !id ? can(user, `${PERM}.create`) : !!d && can(user, `${PERM}.edit`) && flowEditable(d);
  const [form, setForm] = useState<FrForm>(() => emptyFr(today(), fromRequest));
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (d) setForm(toFrForm(d)); }, [d]);
  useEffect(() => { if (request.data?.invoice) setForm((f) => ({ ...f, invoiceId: request.data!.invoice!.id, customerRemarks: request.data!.complaint })); }, [request.data]);
  const set = (p: Partial<FrForm>) => setForm((f) => ({ ...f, ...p }));
  const setLine = (i: number, p: Partial<FrLineForm>) => set({ lines: form.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const goods = useInvoiceGoods(PATH, editable ? form.invoiceId : null, form.docDate);
  const done = async (r: FreeReplacement) => { qc.setQueryData(['free-replacement', r.id], r); await qc.invalidateQueries({ queryKey: ['free-replacements'] }); };
  const save = useMutation({
    mutationFn: () => api<FreeReplacement>(id ? `${PATH}/${id}` : PATH, { method: id ? 'PUT' : 'POST', json: { ...frPayload(form), ...(id ? { rowVersion: d!.rowVersion } : {}) } }),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${PATH}/${r.id}`, { replace: true }); },
  });

  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who entered it cannot approve it. Approval makes the free-replacement order.`
    : d?.order ? `Order ${d.order.docNo} is ${ORDER_STATUSES[d.order.status as OrderStatus] ?? d.order.status}; it is invoiced on a Free Replacement Invoice with no payment step.` : null;

  return (
    <>
      <PageHeader title={d ? `Free replacement ${d.docNo}` : 'New free replacement request'} description={d ? `${d.branch.name} · ${d.party.name}` : 'Goods replaced free under warranty, or supplied free of cost'}
        actions={d && <DocStatusBadge status={d.status} labels={FR_STATUS_LABEL} />} />
      {d && <ActionBar path={PATH} d={d} available={flowActions(user, PERM, d)} labels={FLOW_ACT_LABEL} note={note} onDone={done} />}
      <div className="max-w-5xl space-y-4">
        {d && !editable && (
          <>
            <Card className="grid gap-3 text-sm sm:grid-cols-4">
              <Info label="Date">{formatDate(d.docDate)}</Info>
              <Info label="Customer">{d.party.name}</Info>
              <Info label="Invoice"><Link className="underline" to={`/dispatch/invoices/${d.invoice.id}`}>{d.invoice.docNo}</Link>, {formatDate(d.invoice.docDate)}</Info>
              <Info label="FR type">{FR_TYPES[d.frType]}</Info>
              <Info label="Value of the goods">{formatINR(d.totalValue)}</Info>
              <Info label="New order">{d.order ? <Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link> : '—'}</Info>
              <Info label="Service request">{d.serviceRequest ? <Link className="underline" to={`/service/requests/${d.serviceRequest.id}`}>{d.serviceRequest.docNo}</Link> : '—'}</Info>
              <Info label="Request by">{d.requestByName ?? '—'}</Info>
              <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
              <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
              {d.deliveryAddress && <Info label="Delivery address">{d.deliveryAddress}</Info>}
              {d.customerRemarks && <Info label="Customer remarks">{d.customerRemarks}</Info>}
              {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
              {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            </Card>
            <LineTable head={['#', 'Item', 'Serial no', 'Warranty', 'Qty', 'Rate', 'Value', 'Description']}
              rows={d.lines.map((l) => [l.seq, `${l.item.code} · ${l.item.name}`, l.serial?.serialNo ?? '—', <WarrantyBadge key="w" status={l.warrantyStatus} />, `${Number(l.qty)} ${l.uom.code}`, formatINR(l.rate), formatINR(l.amount), l.description ?? '—'])} />
            {d.sentSerials.length > 0 && (
              <Card className="text-sm">Sent in their place: {d.sentSerials.map((s) => `${s.serialNo} (invoice ${s.invoiceLine?.doc.docNo ?? '—'})`).join(', ')}</Card>
            )}
          </>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const why = frFormError(form); setProblem(why); if (!why) save.mutate(); }}>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <InvoicePick path={PATH} value={form.invoiceId} onChange={(v) => set({ invoiceId: v, lines: [] })} current={goods.data ?? (d ? { ...d.invoice, party: d.party } : null)} />
              <Field label="FR type" htmlFor="frType"><Select id="frType" value={form.frType} onChange={(e) => set({ frType: e.target.value as FrType })}>{Object.entries(FR_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Delivery address" htmlFor="deliveryAddress" className="sm:col-span-4" hint="Blank: the invoice's ship-to address"><Input id="deliveryAddress" maxLength={500} value={form.deliveryAddress} onChange={(e) => set({ deliveryAddress: e.target.value })} /></Field>
              <Field label="Customer remarks" htmlFor="customerRemarks" className="sm:col-span-2"><Textarea id="customerRemarks" rows={2} maxLength={1000} value={form.customerRemarks} onChange={(e) => set({ customerRemarks: e.target.value })} /></Field>
              <Field label="Remarks" htmlFor="remarks" className="sm:col-span-2"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
            </Card>
            <InvoiceGoodsCard goods={goods.data} loading={goods.isLoading && !!form.invoiceId} error={goods.error} used={form.lines.map((l) => l.serialId)} onAdd={(l, s) => set({ lines: [...form.lines, frLineOf(l, s)] })} />
            <Card className="space-y-2">
              <div className="flex items-center justify-between text-sm font-medium"><span>Items to replace</span><span>Value {formatINR(frValue(form))}; free to the customer</span></div>
              {form.lines.map((l, i) => (
                <div key={i} className="grid items-end gap-2 sm:grid-cols-12">
                  <div className="text-sm sm:col-span-4">
                    {l.label ? <>{l.label} {form.frType === 'WARRANTY' && <WarrantyBadge status={l.warranty} />}</> : (
                      <Field label="Item" htmlFor={`item-${i}`}><RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} onChange={(v) => setLine(i, { itemId: v })} label={(x) => `${x.code} · ${x.name}`} /></Field>
                    )}
                  </div>
                  <Field label="Qty" htmlFor={`qty-${i}`} className="sm:col-span-1"><Input id={`qty-${i}`} type="number" min={0} step="any" disabled={!!l.serialId} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                  <Field label="Rate (₹)" htmlFor={`rate-${i}`} className="sm:col-span-2"><Input id={`rate-${i}`} type="number" min={0} step="any" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field>
                  <Field label="Fault or description" htmlFor={`desc-${i}`} className="sm:col-span-4"><Input id={`desc-${i}`} maxLength={500} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              ))}
              {form.frType === 'ADDITIONAL' && (
                <Button type="button" variant="secondary" size="sm" onClick={() => set({ lines: [...form.lines, { serialId: null, itemId: null, label: '', qty: '1', rate: '', description: '', warranty: 'UNKNOWN' }] })}>Add another item</Button>
              )}
              {!form.lines.length && <p className="text-sm text-muted-foreground">Choose the invoice, then add its serial numbers or items.</p>}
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
