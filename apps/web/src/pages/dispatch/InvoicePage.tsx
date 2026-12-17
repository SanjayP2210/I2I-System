import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INVOICE_REASON_ACTIONS, INVOICE_TYPE_CODES, INVOICE_TYPES, invoiceActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { EinvoiceJob, Invoice, InvoiceEligibleOrder, InvoiceFromOrder } from '@/lib/types';
import { SaveError } from '@/components/form';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { ChallanStatusBadge, EinvoiceBadge, InvoiceStatusBadge, invoiceTypeName, TaxCategoryText } from './dispatchUi';
import { canRetryEinvoice } from './challanForm';
import { SerialEditor } from './SerialEditor';
import { GodownPick, usePlaces } from './GodownPick';
import { NO_PLACE } from './places';
import { emptyInvoiceForm, formFromInvoice, formFromOrder, INVOICE_ACT_LABEL, InvoiceAct, invoiceActions, invoiceBody, InvoiceForm, invoiceLines } from './invoiceForm';

/**
 * /dispatch/invoices/new (?orderId=) and /dispatch/invoices/:id: the form while a draft or rejected; otherwise the
 * record view with its actions. Lines come from the order (rate, discount, HSN and tax category); the server works
 * out GST and totals and gives the number on approval.
 */
export default function InvoicePage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const [params] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // While the GSP job runs in the background, the record refreshes itself every few seconds.
  const doc = useQuery({
    queryKey: ['invoices', id], queryFn: () => api<Invoice>(`/dispatch/invoices/${id}`), enabled: !isNew,
    refetchInterval: (q) => (['PENDING', 'CANCEL_PENDING'].includes(q.state.data?.einvoiceStatus ?? '') ? 3000 : false),
  });
  const inv = doc.data;
  const editable = isNew ? can(user, 'dis.invoice.create') : !!inv && can(user, 'dis.invoice.edit') && !invoiceActionRefusal(inv.status, 'edit');
  const eligible = useQuery({ queryKey: ['invoices', 'eligible'], queryFn: () => api<InvoiceEligibleOrder[]>('/dispatch/invoices/eligible'), enabled: isNew && editable });
  const [form, setForm] = useState<InvoiceForm>({ ...emptyInvoiceForm(), orderId: params.get('orderId') ?? '' });
  const source = useQuery({
    queryKey: ['invoices', 'from-order', form.orderId], queryFn: () => api<InvoiceFromOrder>(`/dispatch/invoices/from-order/${form.orderId}`),
    enabled: editable && !!form.orderId && can(user, 'dis.invoice.create'),
  });
  const set = <K extends keyof InvoiceForm>(k: K, v: InvoiceForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Godowns of the branch and usable stock of the order's items (3a-2); an invoice made from a challan sends no goods itself.
  const fromChallan = !!inv?.challanId;
  const places = usePlaces('/dispatch/invoices', (source.data?.lines ?? []).map((l) => l.itemId), editable && !fromChallan);

  useEffect(() => {
    if (inv) setForm(formFromInvoice(inv));
  }, [inv]);
  // A new invoice starts from the order: its suggested type, addresses and everything left to invoice.
  useEffect(() => {
    const s = source.data;
    if (!s || !isNew) return;
    setForm((f) => formFromOrder(f, s));
  }, [source.data, isNew]);

  const done = async (r: Invoice) => {
    qc.setQueryData(['invoices', r.id], r);
    await qc.invalidateQueries({ queryKey: ['invoices'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id || q.queryKey.length > 2 });
    if (isNew) navigate(`/dispatch/invoices/${r.id}`, { replace: true });
  };
  const lines = invoiceLines(form);
  const save = useMutation({
    mutationFn: () => api<Invoice>(isNew ? '/dispatch/invoices' : `/dispatch/invoices/${id}`, { method: isNew ? 'POST' : 'PUT', json: invoiceBody(form, inv?.rowVersion) }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const own = (lineId: string) => Number(inv?.lines.find((l) => l.orderLineId === lineId)?.qty ?? 0);

  return (
    <>
      <PageHeader title={isNew ? 'New invoice' : `Invoice ${inv!.docNo ?? '(not issued yet)'}`}
        description={inv ? `${invoiceTypeName(inv.invoiceType)} · ${inv.party.name} · order ${inv.order.docNo} · ${inv.branch.name}` : 'From an order released by Invoice Clearance; numbered when approved'}
        actions={inv && <><div className="flex gap-2"><InvoiceStatusBadge status={inv.status} />{inv.einvoiceStatus !== 'NOT_REQUIRED' && <EinvoiceBadge status={inv.einvoiceStatus} />}</div><PrintButton doc="invoices" id={inv.id} /></>} />
      {inv && <Actions inv={inv} onDone={done} />}
      {editable ? (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Order (released for invoicing)" htmlFor="orderId">
              {isNew ? (
                <Select id="orderId" value={form.orderId} onChange={(e) => setForm({ ...emptyInvoiceForm(form.docDate), orderId: e.target.value })}>
                  <option value="">Choose…</option>
                  {eligible.data?.map((o) => <option key={o.id} value={o.id}>{o.docNo} · {o.party.name}</option>)}
                </Select>
              ) : <Input id="orderId" disabled value={inv!.order.docNo} />}
            </Field>
            <Field label="Invoice type" htmlFor="invoiceType">
              <Select id="invoiceType" value={form.invoiceType} onChange={(e) => set('invoiceType', e.target.value)}>
                <option value="">Choose…</option>
                {INVOICE_TYPE_CODES.map((t) => <option key={t} value={t}>{INVOICE_TYPES[t].name}</option>)}
              </Select>
            </Field>
            <Field label="Invoice date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            <Field label="Bill-to address" htmlFor="billToAddress"><Textarea id="billToAddress" rows={2} maxLength={500} value={form.billToAddress} onChange={(e) => set('billToAddress', e.target.value)} /></Field>
            <Field label="Ship-to address" htmlFor="shipToAddress"><Textarea id="shipToAddress" rows={2} maxLength={500} value={form.shipToAddress} onChange={(e) => set('shipToAddress', e.target.value)} /></Field>
            <Field label="Remarks" htmlFor="remarks"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
            <Field label="Transporter" htmlFor="transporterName"><Input id="transporterName" maxLength={120} value={form.transporterName} onChange={(e) => set('transporterName', e.target.value)} /></Field>
            <Field label="Transporter GSTIN" htmlFor="transporterGstin"><Input id="transporterGstin" maxLength={15} value={form.transporterGstin} onChange={(e) => set('transporterGstin', e.target.value)} /></Field>
            <Field label="Mode" htmlFor="transportMode">
              <Select id="transportMode" value={form.transportMode} onChange={(e) => set('transportMode', e.target.value)}>
                <option value="">—</option>{['ROAD', 'RAIL', 'AIR', 'SHIP'].map((m) => <option key={m} value={m}>{m[0] + m.slice(1).toLowerCase()}</option>)}
              </Select>
            </Field>
            <Field label="Vehicle no" htmlFor="vehicleNo"><Input id="vehicleNo" maxLength={20} value={form.vehicleNo} onChange={(e) => set('vehicleNo', e.target.value)} /></Field>
            <Field label="LR no" htmlFor="lrNo"><Input id="lrNo" maxLength={30} value={form.lrNo} onChange={(e) => set('lrNo', e.target.value)} /></Field>
            <Field label="LR date" htmlFor="lrDate"><Input id="lrDate" type="date" value={form.lrDate} onChange={(e) => set('lrDate', e.target.value)} /></Field>
          </Card>
          {source.data && (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2">Tax category</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Ordered</th><th className="px-3 py-2 text-right">Left</th><th className="px-3 py-2">Invoice now</th>{!fromChallan && <th className="px-3 py-2">From godown</th>}</tr>
                </thead>
                <tbody>
                  {source.data.lines.map((l) => {
                    const left = l.pending + own(l.id);
                    return (
                      <tr key={l.id} className="border-t border-border">
                        <td className="px-3 py-2">{l.seq}</td>
                        <td className="px-3 py-2">{l.item.code}: {l.item.name}</td>
                        <td className="px-3 py-2 font-mono text-xs">{l.hsn.code}</td>
                        <td className="px-3 py-2"><TaxCategoryText category={l.taxCategory} /></td>
                        <td className="px-3 py-2 text-right">{formatINR(l.rate)}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                        <td className="px-3 py-2 text-right">{formatNumber(left)}</td>
                        <td className="px-3 py-2"><Input aria-label={`Quantity for line ${l.seq}`} className="w-28" type="number" min={0} max={left} step="0.0001" disabled={left <= 0}
                          value={form.qty[l.id] ?? ''} onChange={(e) => set('qty', { ...form.qty, [l.id]: e.target.value })} /></td>
                        {!fromChallan && <td className="px-3 py-2"><GodownPick id={`godown-${l.seq}`} places={places.data} itemId={l.itemId} disabled={left <= 0} value={form.place[l.id] ?? NO_PLACE}
                          onChange={(v) => set('place', { ...form.place, [l.id]: v })} /></td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          )}
          {source.data && !source.data.released && <Alert tone="info">Invoice Clearance has not released this order yet.</Alert>}
          {isNew && eligible.data && !eligible.data.length && <Alert tone="info">No order is ready: an order must be released by Invoice Clearance (payment received or credit terms met) first.</Alert>}
          {inv?.reason && <Alert tone="info">Rejected: {inv.reason}</Alert>}
          <p className="text-xs text-muted-foreground">GST, totals and the round-off are worked out when you save: nil rated, exempt, non-GST and zero-rated lines carry 0% GST and are shown apart.</p>
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !form.orderId || !form.invoiceType || !lines.length}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to="/dispatch/invoices"><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      ) : null}
      {inv && <Record inv={inv} />}
      {inv && inv.status !== 'CN' && <div className="mt-4 max-w-6xl"><SerialEditor key={inv.rowVersion} path={`/dispatch/invoices/${inv.id}`} doc={inv} lines={inv.lines} onSaved={done} /></div>}
      {inv && inv.einvoiceStatus !== 'NOT_REQUIRED' && can(user, 'dis.einvoice.view') && <EinvoicePanel inv={inv} onDone={done} />}
    </>
  );
}

function Actions({ inv, onDone }: { inv: Invoice; onDone: (r: Invoice) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<InvoiceAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: InvoiceAct) => api<Invoice>(`/dispatch/invoices/${inv.id}/${a}`, { method: 'POST', json: { rowVersion: inv.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = invoiceActions(user, inv.status);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => (INVOICE_REASON_ACTIONS.includes(a) ? setAsking(a) : act.mutate(a))}>{INVOICE_ACT_LABEL[a]}</Button>)}
        {inv.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{inv.approvalStep ? ` (step ${inv.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{INVOICE_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ inv }: { inv: Invoice }) {
  const intra = inv.intraState;
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Invoice no">{inv.docNo ?? 'Given on approval'}</Info>
        <Info label="Date">{formatDate(inv.docDate)}</Info>
        <Info label="Order"><Link className="underline" to={`/orders/${inv.order.id}`}>{inv.order.docNo}</Link></Info>
        {inv.challan && <Info label="Challan"><Link className="underline" to={`/dispatch/challans/${inv.challan.id}`}>{inv.challan.docNo ?? 'Draft'}</Link> <ChallanStatusBadge status={inv.challan.status} /></Info>}
        <Info label="Customer PO">{inv.poNo ?? '—'}{inv.poDate ? `, ${formatDate(inv.poDate)}` : ''}</Info>
        <Info label="Seller GSTIN">{inv.gstin}</Info>
        <Info label="Place of supply">{intra ? 'Within the state (CGST and SGST)' : 'Other state (IGST)'}</Info>
        <Info label="Transport">{[inv.transporterName, inv.vehicleNo, inv.lrNo && `LR ${inv.lrNo}`].filter(Boolean).join(' · ') || '—'}</Info>
        <Info label="Submitted by">{inv.enteredByName ?? '—'}</Info>
        <Info label="Issued by">{inv.authByName ? `${inv.authByName}, ${formatDateTime(inv.authAt)}` : '—'}</Info>
        {inv.reason && <Info label={inv.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{inv.reason}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2">Tax category</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">GST %</th><th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2 text-right">{intra ? 'CGST + SGST' : 'IGST'}</th></tr>
          </thead>
          <tbody>
            {inv.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.serialNos ? <div className="text-xs text-muted-foreground">Serials: {l.serialNos}</div> : null}
                  {l.godown && <div className="text-xs text-muted-foreground">From {l.godown.code}{l.location ? ` / ${l.location.code}` : ''}</div>}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.hsn.code}</td>
                <td className="px-3 py-2"><TaxCategoryText category={l.taxCategory} /></td>
                <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right">{formatINR(l.rate)}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.gstRate)}</td>
                <td className="px-3 py-2 text-right">{formatINR(l.amount)}</td>
                <td className="px-3 py-2 text-right">{formatINR(intra ? Number(l.cgstAmount) + Number(l.sgstAmount) : l.igstAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card className="ml-auto grid max-w-sm gap-1 text-sm">
        <Row label="Taxable value" value={inv.taxableTotal} />
        {Number(inv.nonTaxableTotal) !== 0 && <Row label="Nil rated, exempt, non-GST and zero-rated" value={inv.nonTaxableTotal} />}
        {intra ? <><Row label="CGST" value={inv.cgstTotal} /><Row label="SGST" value={inv.sgstTotal} /></> : <Row label="IGST" value={inv.igstTotal} />}
        <Row label="Round-off" value={inv.roundOff} />
        <div className="flex justify-between border-t border-border pt-1 font-semibold"><span>Invoice total</span><span>{formatINR(inv.invoiceTotal)}</span></div>
      </Card>
    </div>
  );
}

/**
 * E-invoice and e-way bill (01 #10): the IRN, acknowledgement and e-way bill once the background GSP job is done, its
 * attempts and errors, and Retry for a failed job (dis.einvoice.create). The invoice stays usable meanwhile.
 */
function EinvoicePanel({ inv, onDone }: { inv: Invoice; onDone: (r: Invoice) => void }) {
  const { user } = useAuth();
  const jobs = useQuery({ queryKey: ['invoices', inv.id, 'einvoice', inv.einvoiceStatus], queryFn: () => api<EinvoiceJob[]>(`/dispatch/invoices/${inv.id}/einvoice`) });
  const retry = useMutation({ mutationFn: () => api<Invoice>(`/dispatch/invoices/${inv.id}/einvoice/retry`, { method: 'POST', json: { rowVersion: inv.rowVersion } }), onSuccess: onDone });
  return (
    <Card className="mt-4 max-w-6xl space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">E-invoice and e-way bill</h2>
        <EinvoiceBadge status={inv.einvoiceStatus} />
        {canRetryEinvoice(user, inv.status, inv.einvoiceStatus) && <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>{retry.isPending ? 'Queuing…' : 'Retry'}</Button>}
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="IRN"><span className="break-all font-mono text-xs" data-testid="irn">{inv.irn ?? '—'}</span></Info>
        <Info label="Ack no">{inv.ackNo ? `${inv.ackNo}${inv.ackDate ? `, ${formatDateTime(inv.ackDate)}` : ''}` : '—'}</Info>
        <Info label="E-way bill">{inv.ewayNo ? `${inv.ewayNo}${inv.ewayValidUntil ? `, valid until ${formatDateTime(inv.ewayValidUntil)}` : ''}` : '—'}</Info>
        <Info label="Signed QR">{inv.signedQr ? 'Received' : '—'}</Info>
      </div>
      <SaveError error={retry.error} />
      {!!jobs.data?.length && (
        <table className="w-full text-xs">
          <thead className="text-left uppercase tracking-wide text-muted-foreground"><tr><th className="py-1">Job</th><th>Provider</th><th>Status</th><th>Attempts</th><th>Queued</th><th>Error</th></tr></thead>
          <tbody>
            {jobs.data.map((j) => (
              <tr key={j.id} className="border-t border-border">
                <td className="py-1">{j.operation === 'GENERATE' ? 'Generate IRN' : 'Cancel IRN'}</td><td>{j.provider}</td><td>{j.status}</td>
                <td>{j.attempts} of {j.maxAttempts}</td><td>{formatDateTime(j.createdAt)}</td><td className="text-danger">{j.error ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => <div className="flex justify-between"><span className="text-muted-foreground">{label}</span><span>{formatINR(value)}</span></div>;
