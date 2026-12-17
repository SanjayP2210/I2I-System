import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { DEFAULT_BUSINESS_TERMS, effectiveTaxCategory, lineTaxTotals, REASON_ACTIONS, SalesAction, salesActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Item, SalesDoc } from '@/lib/types';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { StatusBadge } from './salesUi';
import { TaxCategoryText } from '../dispatch/dispatchUi';

type Kind = 'quotation' | 'proforma';
interface LineForm { itemId: string | null; item?: Pick<Item, 'id' | 'code' | 'name'> & { gst?: number; unit?: string; taxCategory?: string | null }; qty: string; listRate: string; discPct: string; description: string; deliveryDays: string; costPrice: string }
interface DocForm {
  docDate: string; partyId: string | null; contactName: string; contactPhone: string; contactEmail: string; paymentTermId: string | null;
  deliveryTerms: string; validUntil: string; poNo: string; poDate: string; notes: string; terms: { term: string; text: string }[]; lines: LineForm[];
}

const today = () => new Date().toISOString().slice(0, 10);
const plus30 = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
const emptyLine = (): LineForm => ({ itemId: null, qty: '1', listRate: '', discPct: '0', description: '', deliveryDays: '', costPrice: '' });
const emptyForm = (): DocForm => ({
  docDate: today(), partyId: null, contactName: '', contactPhone: '', contactEmail: '', paymentTermId: null, deliveryTerms: '', validUntil: plus30(),
  poNo: '', poDate: '', notes: '', terms: DEFAULT_BUSINESS_TERMS.slice(0, 3).map((term) => ({ term, text: '' })), lines: [emptyLine()],
});
const fromDoc = (d: SalesDoc): DocForm => ({
  docDate: d.docDate.slice(0, 10), partyId: d.partyId, contactName: d.contactName ?? '', contactPhone: d.contactPhone ?? '', contactEmail: d.contactEmail ?? '',
  paymentTermId: d.paymentTermId, deliveryTerms: d.deliveryTerms ?? '', validUntil: d.validUntil?.slice(0, 10) ?? '', poNo: d.poNo ?? '', poDate: d.poDate?.slice(0, 10) ?? '',
  notes: d.notes ?? '', terms: d.terms,
  lines: d.lines.map((l) => ({ itemId: l.itemId, item: { ...l.item, gst: Number(l.gstRate), unit: l.uom.code, taxCategory: l.taxCategory }, qty: String(Number(l.qty)), listRate: String(Number(l.listRate)), discPct: String(Number(l.discPct)), description: l.description ?? '', deliveryDays: l.deliveryDays?.toString() ?? '', costPrice: l.costPrice !== undefined ? String(Number(l.costPrice)) : '' })),
});
const n = (s: string) => (s.trim() === '' ? undefined : Number(s));

/** Body for the API: blanks left out, numbers as numbers; the cost price only when this role may see it. */
function toBody(kind: Kind, f: DocForm, showCost: boolean) {
  const opt = (s: string) => s.trim() || undefined;
  return {
    docDate: f.docDate, partyId: f.partyId, contactName: opt(f.contactName), contactPhone: opt(f.contactPhone), contactEmail: opt(f.contactEmail),
    paymentTermId: f.paymentTermId ?? undefined, deliveryTerms: opt(f.deliveryTerms), notes: opt(f.notes),
    terms: f.terms.filter((t) => t.term.trim() && t.text.trim()),
    ...(kind === 'quotation' ? { validUntil: opt(f.validUntil) } : { poNo: opt(f.poNo), poDate: opt(f.poDate) }),
    lines: f.lines.filter((l) => l.itemId).map((l) => ({
      itemId: l.itemId, qty: Number(l.qty), listRate: n(l.listRate), discPct: n(l.discPct) ?? 0, description: opt(l.description),
      deliveryDays: n(l.deliveryDays), ...(showCost && n(l.costPrice) !== undefined ? { costPrice: n(l.costPrice) } : {}),
    })),
  };
}

/**
 * /sales/quotations/new, /sales/quotations/:id and /sales/proformas/:id: one full page that is the form while the
 * document is a draft (or rejected) and the user may edit it, and the record view otherwise, with the next steps
 * the status allows (13: work happens from the record). Reasons are typed inline, never in a pop-up.
 */
export default function SalesDocPage({ kind }: { kind: Kind }) {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const path = kind === 'quotation' ? 'quotations' : 'proformas';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: [path, id], queryFn: () => api<SalesDoc>(`/sales/${path}/${id}`), enabled: !isNew });
  const d = doc.data;
  const canEdit = can(user, `sal.${kind}.${isNew ? 'create' : 'edit'}`);
  const editable = isNew ? canEdit : !!d && canEdit && !salesActionRefusal({ kind, status: d.status }, 'edit');
  const showCost = !isHidden(user, 'cost_price');
  const [form, setForm] = useState<DocForm>(emptyForm);
  useEffect(() => { if (d) setForm(fromDoc(d)); }, [d]);

  const done = async (r: SalesDoc) => {
    await qc.invalidateQueries({ queryKey: [path], refetchType: 'all' });
    qc.setQueryData([path, r.id], r);
    if (isNew) navigate(`/sales/${path}/${r.id}`, { replace: true });
  };
  const save = useMutation({
    mutationFn: () => api<SalesDoc>(isNew ? `/sales/${path}` : `/sales/${path}/${id}`, { method: isNew ? 'POST' : 'PUT', json: { ...toBody(kind, form, showCost), ...(d ? { rowVersion: d.rowVersion } : {}) } }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  const title = isNew ? 'New quotation' : `${kind === 'quotation' ? 'Quotation' : 'Proforma'} ${d!.displayNo}`;
  return (
    <>
      <PageHeader title={title} description={d ? `${d.party.name} · ${d.branch.name} · ${formatDate(d.docDate)}` : 'Party, items, terms and validity; numbered when saved'}
        actions={d && <><span className="flex items-center gap-2"><StatusBadge status={d.status} />{d.acceptedAt && <span className="text-xs text-green-700">Accepted {formatDate(d.acceptedAt)}</span>}</span><PrintButton doc={kind === 'quotation' ? 'quotations' : 'proformas'} id={d.id} /></>} />
      {d && <Actions kind={kind} doc={d} onDone={done} />}
      {editable ? (
        <EditForm kind={kind} form={form} setForm={setForm} doc={d} showCost={showCost} saving={save.isPending} error={save.error} onSave={() => save.mutate()} />
      ) : d && <RecordView kind={kind} doc={d} />}
    </>
  );
}

// ---------------------------------------------------------------- actions

const LABEL: Record<SalesAction, string> = { edit: 'Edit', submit: 'Submit for approval', approve: 'Approve', reject: 'Reject', cancel: 'Cancel document', close: 'Close', accept: 'Customer accepted', revise: 'Revise' };
const PERM: Record<SalesAction, string> = { edit: 'edit', submit: 'edit', approve: 'approve', reject: 'approve', cancel: 'cancel', close: 'edit', accept: 'edit', revise: 'edit' };

function Actions({ kind, doc, onDone }: { kind: Kind; doc: SalesDoc; onDone: (r: SalesDoc) => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const path = kind === 'quotation' ? 'quotations' : 'proformas';
  const [asking, setAsking] = useState<SalesAction | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: SalesAction) => api<SalesDoc>(`/sales/${path}/${doc.id}/${a}`, { method: 'POST', json: { rowVersion: doc.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const proforma = useMutation({
    mutationFn: () => api<SalesDoc>(`/sales/proformas/from-quotation/${doc.id}`, { method: 'POST', json: {} }),
    onSuccess: (p) => navigate(`/sales/proformas/${p.id}`),
  });
  const available = (['submit', 'approve', 'reject', 'accept', 'revise', 'close', 'cancel'] as SalesAction[])
    .filter((a) => !salesActionRefusal({ kind, status: doc.status, acceptedAt: doc.acceptedAt }, a) && can(user, `sal.${kind}.${PERM[a]}`));
  const canProforma = kind === 'quotation' && doc.status === 'AU' && !!doc.acceptedAt && can(user, 'sal.proforma.create');
  if (!available.length && !canProforma) return null;
  const run = (a: SalesAction) => (REASON_ACTIONS.includes(a) || a === 'close' ? (setAsking(a), setReason('')) : act.mutate(a));

  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => (
          <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => run(a)}>{LABEL[a]}</Button>
        ))}
        {canProforma && <Button size="sm" disabled={proforma.isPending} onClick={() => proforma.mutate()}>Create proforma</Button>}
        {doc.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{doc.approvalStep ? ` (step ${doc.approvalStep})` : ''}; the person who entered it cannot approve it.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={asking === 'close' ? 'Closing remarks (optional)' : `Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1">
            <Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button type="submit" size="sm" disabled={act.isPending || (asking !== 'close' && !reason.trim())}>{LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error ?? proforma.error} />
    </Card>
  );
}

// ---------------------------------------------------------------- record view

function RecordView({ kind, doc }: { kind: Kind; doc: SalesDoc }) {
  const showCost = doc.lines.some((l) => l.costPrice !== undefined);
  const showMargin = doc.lines.some((l) => l.margin !== undefined && l.margin !== null);
  return (
    <div className="max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-3">
        <Info label="Party">{doc.party.name} <span className="font-mono text-xs text-muted-foreground">{doc.party.gstin ?? doc.party.code}</span></Info>
        <Info label="Contact">{[doc.contactName, doc.contactPhone, doc.contactEmail].filter(Boolean).join(' · ') || '—'}</Info>
        <Info label="Payment terms">{doc.paymentTerm ? `${doc.paymentTerm.code}: ${doc.paymentTerm.name}` : '—'}</Info>
        <Info label="Delivery">{doc.deliveryTerms || '—'}</Info>
        {kind === 'quotation'
          ? <Info label="Valid until">{doc.validUntil ? formatDate(doc.validUntil) : '—'}</Info>
          : <Info label="Customer PO">{[doc.poNo, doc.poDate && formatDate(doc.poDate)].filter(Boolean).join(', ') || '—'}</Info>}
        <Info label="Tax">{doc.intraState ? 'CGST + SGST (same state)' : 'IGST (other state)'}</Info>
        <Info label="Entered by">{doc.enteredByName ?? '—'}</Info>
        <Info label="Authorised by">{doc.authByName ? `${doc.authByName}, ${formatDateTime(doc.authAt)}` : '—'}</Info>
        {doc.reason && <Info label={doc.status === 'RJ' ? 'Rejected because' : doc.status === 'CN' ? 'Cancelled because' : 'Remarks'}>{doc.reason}</Info>}
        {kind === 'proforma' && doc.order && <Info label="Order"><Link className="underline" to={`/orders/${doc.order.id}`}>{doc.order.docNo}</Link></Info>}
        {kind === 'proforma' && doc.quotation && <Info label="Quotation"><Link className="underline" to={`/sales/quotations/${doc.quotation.id}`}>{doc.quotation.docNo}</Link></Info>}
        {kind === 'quotation' && !!doc.proformas?.length && (
          <Info label="Proformas">{doc.proformas.map((p) => <Link key={p.id} className="mr-2 underline" to={`/sales/proformas/${p.id}`}>{p.docNo}</Link>)}</Info>
        )}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2">Tax category</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">List rate</th><th className="px-3 py-2 text-right">Disc %</th><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">GST %</th><th className="px-3 py-2 text-right">Amount</th>{showCost && <th className="px-3 py-2 text-right">Cost</th>}{showMargin && <th className="px-3 py-2 text-right">Margin</th>}</tr>
          </thead>
          <tbody>
            {doc.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2"><div className="font-medium">{l.item.name}</div><div className="font-mono text-xs text-muted-foreground">{l.item.code}{l.description ? ` · ${l.description}` : ''}{l.deliveryDays != null ? ` · ${l.deliveryDays} days` : ''}</div></td>
                <td className="px-3 py-2 font-mono text-xs">{l.hsn.code}</td>
                <td className="px-3 py-2"><TaxCategoryText category={l.taxCategory} /></td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.listRate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.discPct)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.rate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.gstRate)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.amount)}</td>
                {showCost && <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.costPrice)}</td>}
                {showMargin && <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.margin ?? null)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2 text-sm">
          <h2 className="text-sm font-semibold">Business terms</h2>
          {doc.terms.length ? doc.terms.map((t, i) => <div key={i}><span className="font-medium">{t.term}:</span> {t.text}</div>) : <p className="text-muted-foreground">None</p>}
          {doc.notes && <p className="whitespace-pre-wrap border-t border-border pt-2">{doc.notes}</p>}
          {!!doc.revisions?.length && <p className="border-t border-border pt-2 text-xs text-muted-foreground">Earlier revisions: {doc.revisions.map((r) => `R${r.revision} (${formatINR(r.grandTotal)})`).join(', ')}</p>}
        </Card>
        <Totals doc={doc} />
      </div>
    </div>
  );
}

const Info = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><div className="text-xs text-muted-foreground">{label}</div><div>{children}</div></div>
);

function Totals({ doc }: { doc: Pick<SalesDoc, 'subTotal' | 'discountTotal' | 'taxableTotal' | 'nonTaxableTotal' | 'cgstTotal' | 'sgstTotal' | 'igstTotal' | 'taxTotal' | 'grandTotal' | 'intraState'> }) {
  const row = (label: string, v: string | number, strong = false) => (
    <div className={`flex justify-between ${strong ? 'border-t border-border pt-2 text-base font-semibold' : ''}`}><span>{label}</span><span className="tabular-nums">{formatINR(v)}</span></div>
  );
  return (
    <Card className="space-y-1 text-sm">
      {row('Sub total', doc.subTotal)}
      {row('Discount', doc.discountTotal)}
      {row('Taxable', doc.taxableTotal)}
      {Number(doc.nonTaxableTotal) !== 0 && row('Nil rated, exempt, non-GST and zero-rated', doc.nonTaxableTotal)}
      {doc.intraState ? <>{row('CGST', doc.cgstTotal)}{row('SGST', doc.sgstTotal)}</> : row('IGST', doc.igstTotal)}
      {row('Total', doc.grandTotal, true)}
    </Card>
  );
}

// ---------------------------------------------------------------- form

function EditForm({ kind, form, setForm, doc, showCost, saving, error, onSave }: {
  kind: Kind; form: DocForm; setForm: (f: DocForm | ((f: DocForm) => DocForm)) => void; doc?: SalesDoc; showCost: boolean; saving: boolean; error: unknown; onSave: () => void;
}) {
  const set = <K extends keyof DocForm>(k: K, v: DocForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i: number, patch: Partial<LineForm>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  // Preview: the server works out the final figures (GST rate in force on the date, CGST/SGST or IGST by state).
  const preview = useMemo(() => lineTaxTotals(form.lines.filter((l) => l.itemId && Number(l.qty) > 0).map((l) => ({ qty: Number(l.qty), listRate: Number(l.listRate) || 0, discPct: Number(l.discPct) || 0, gstRate: l.item?.gst ?? 0, taxCategory: l.item?.taxCategory })), true), [form.lines]);
  const ready = form.partyId && form.lines.some((l) => l.itemId && Number(l.qty) > 0);

  return (
    <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(); }} noValidate>
      <SaveError error={error} />
      {doc?.status === 'RJ' && <Alert tone="info">Rejected: {doc.reason}. Saving a change makes it a draft again; then submit it.</Alert>}
      <Card className="grid gap-4 sm:grid-cols-3">
        <Field label="Party (approved customers)" htmlFor="partyId" className="sm:col-span-2">
          <RefSelect id="partyId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.partyId} disabled={kind === 'proforma'}
            onChange={(v) => set('partyId', v)} allowEmpty emptyLabel="Choose…" current={doc?.party ?? null}
            label={(p: { code: string; name: string; type?: string }) => `${p.name} (${p.code})${p.type === 'VENDOR' ? ' – vendor' : ''}`} />
        </Field>
        <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
        <Field label="Contact person" htmlFor="contactName"><Input id="contactName" maxLength={100} value={form.contactName} onChange={(e) => set('contactName', e.target.value)} /></Field>
        <Field label="Contact phone" htmlFor="contactPhone"><Input id="contactPhone" type="tel" maxLength={30} value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} /></Field>
        <Field label="Contact email" htmlFor="contactEmail"><Input id="contactEmail" type="email" value={form.contactEmail} onChange={(e) => set('contactEmail', e.target.value)} /></Field>
        <Field label="Payment terms" htmlFor="paymentTermId">
          <RefSelect id="paymentTermId" endpoint="/masters/payment-terms" value={form.paymentTermId} onChange={(v) => set('paymentTermId', v)} allowEmpty emptyLabel="None"
            current={doc?.paymentTerm ?? null} label={(t: { code: string; name: string }) => `${t.code}: ${t.name}`} />
        </Field>
        <Field label="Delivery terms" htmlFor="deliveryTerms"><Input id="deliveryTerms" maxLength={500} value={form.deliveryTerms} onChange={(e) => set('deliveryTerms', e.target.value)} /></Field>
        {kind === 'quotation'
          ? <Field label="Valid until" htmlFor="validUntil"><Input id="validUntil" type="date" value={form.validUntil} onChange={(e) => set('validUntil', e.target.value)} /></Field>
          : <>
              <Field label="Customer PO no." htmlFor="poNo"><Input id="poNo" maxLength={60} value={form.poNo} onChange={(e) => set('poNo', e.target.value)} /></Field>
              <Field label="PO date" htmlFor="poDate"><Input id="poDate" type="date" value={form.poDate} onChange={(e) => set('poDate', e.target.value)} /></Field>
            </>}
      </Card>

      <Card className="space-y-3">
        <h2 className="text-sm font-semibold">Items</h2>
        <p className="text-xs text-muted-foreground">Approved items only. Unit, HSN and the GST rate in force on the date come from the item master when you save.</p>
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
            <Field label="Delivery days" htmlFor={`days-${i}`} className="sm:col-span-1"><Input id={`days-${i}`} type="number" min={0} value={l.deliveryDays} onChange={(e) => setLine(i, { deliveryDays: e.target.value })} /></Field>
            {showCost && <Field label="Cost (₹)" htmlFor={`cost-${i}`} className="sm:col-span-1"><Input id={`cost-${i}`} type="number" min={0} step="0.0001" placeholder="item" value={l.costPrice} onChange={(e) => setLine(i, { costPrice: e.target.value })} /></Field>}
            <div className={`flex items-center justify-end gap-2 pb-2 text-sm tabular-nums ${showCost ? 'sm:col-span-2' : 'sm:col-span-3'}`}>
              <span title="Taxable amount">{formatINR((Number(l.qty) || 0) * (Number(l.listRate) || 0) * (1 - (Number(l.discPct) || 0) / 100))}</span>
              <Button variant="ghost" size="sm" aria-label={`Remove item ${i + 1}`} disabled={form.lines.length === 1} onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" /></Button>
            </div>
            <Field label="Description" htmlFor={`desc-${i}`} className="sm:col-span-12"><Input id={`desc-${i}`} maxLength={500} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></Field>
          </div>
        ))}
        <Button variant="secondary" size="sm" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, emptyLine()] }))}><Plus className="h-4 w-4" /> Add item</Button>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold">Business terms</h2>
          {form.terms.map((t, i) => (
            <div key={i} className="flex gap-2">
              <Input aria-label={`Term ${i + 1}`} className="w-40" maxLength={60} list="term-names" value={t.term} onChange={(e) => set('terms', form.terms.map((x, j) => (j === i ? { ...x, term: e.target.value } : x)))} />
              <Input aria-label={`Wording ${i + 1}`} maxLength={500} value={t.text} onChange={(e) => set('terms', form.terms.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
              <Button variant="ghost" size="sm" aria-label={`Remove term ${i + 1}`} onClick={() => set('terms', form.terms.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <datalist id="term-names">{DEFAULT_BUSINESS_TERMS.map((t) => <option key={t} value={t} />)}</datalist>
          <Button variant="ghost" size="sm" onClick={() => set('terms', [...form.terms, { term: '', text: '' }])}><Plus className="h-4 w-4" /> Add term</Button>
          <Field label="Notes" htmlFor="notes"><Textarea id="notes" rows={3} maxLength={2000} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
        </Card>
        <div className="space-y-2">
          <Totals doc={{ ...(Object.fromEntries(Object.entries(preview).map(([k, v]) => [k, String(v)])) as Record<string, string>), intraState: true } as never} />
          <p className="text-xs text-muted-foreground">Preview at today&apos;s item GST rates, split as CGST and SGST. Saved figures use the rate in force on the date and IGST for a party in another state.</p>
        </div>
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || !ready}>{saving ? 'Saving…' : doc ? 'Save changes' : 'Save draft'}</Button>
        <Link to={`/sales/${kind === 'quotation' ? 'quotations' : 'proformas'}`}><Button variant="secondary">Back to list</Button></Link>
      </div>
    </form>
  );
}
