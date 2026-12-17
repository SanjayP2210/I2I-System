import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PO_REASON_ACTIONS, PO_TAX_TYPE_CODES, PO_TAX_TYPES, PO_TYPE_CODES, PO_TYPES, poActionRefusal, PoTaxType, PoType, QC_TYPE_CODES, QC_TYPES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from '../stores/openingStockForm';
import { DocRef, Ref } from './purchaseForm';
import { addPendingLines, emptyPoForm, emptyPoLine, formFromPo, PendingLine, Po, PO_ACT_LABEL, PoAct, poActions, poBody, PoForm, poFormProblem } from './poForm';
import { PoStatusBadge, SourceBadge } from './purchaseUi';

const PATH = '/purchase/orders';
type Party = Ref & { isActive?: boolean };

/**
 * /purchase/orders/new and /purchase/orders/:id: the form while a draft or rejected, otherwise the record with its
 * actions (12 Stores "Store Purchase Order form"). Pending indents pulls approved indent lines into the PO (any part of
 * what is left). A blank rate takes the vendor price master's rate, else the item's purchase rate; tax comes from each
 * item's HSN rate on the PO date and is worked out on saving.
 */
export default function PoPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['po', id], queryFn: () => api<Po>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'pur.po.create') : !!d && can(user, 'pur.po.edit') && !poActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<PoForm>(emptyPoForm());
  const [showPending, setShowPending] = useState(false);
  useEffect(() => { if (d) setForm(formFromPo(d)); }, [d]);
  const setLine = (i: number, patch: Partial<PoForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const setTerm = (i: number, patch: Partial<PoForm['terms'][number]>) => setForm((f) => ({ ...f, terms: f.terms.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));

  const done = async (r: Po) => {
    qc.setQueryData(['po', r.id], r);
    await qc.invalidateQueries({ queryKey: ['po'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['po-pending-indents'] });
    await qc.invalidateQueries({ queryKey: ['shortage'] });
    await qc.invalidateQueries({ queryKey: ['indent'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = poFormProblem(form);
  const save = useMutation({ mutationFn: () => api<Po>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: poBody(form, { rowVersion: d?.rowVersion, hideRates: hide }) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;

  return (
    <>
      <PageHeader title={isNew ? 'New purchase order' : `Purchase order ${d!.docNo}`}
        description={d ? `${d.branch.name} · ${d.vendor.name}` : 'Lines from approved indents (Pending indents) or by hand; numbered from the branch\'s PO series on saving'}
        actions={d && <><PoStatusBadge status={d.status} /><PrintButton doc="purchase-orders" id={d.id} /></>} />
      {d && <Actions d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-4">
            <Field label="PO date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Vendor" htmlFor="vendorId" className="sm:col-span-2">
              <RefSelect<Party> id="vendorId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.vendorId} label={(p) => `${p.code} · ${p.name}`}
                current={d?.vendor ?? null} onChange={(v) => setForm({ ...form, vendorId: v ?? '' })} />
            </Field>
            <Field label="PO type" htmlFor="poType">
              <Select id="poType" value={form.poType} onChange={(e) => setForm({ ...form, poType: e.target.value })}>{PO_TYPE_CODES.map((k) => <option key={k} value={k}>{PO_TYPES[k]}</option>)}</Select>
            </Field>
            <Field label="Vendor address" htmlFor="vendorAddress" className="sm:col-span-2"><Input id="vendorAddress" maxLength={500} value={form.vendorAddress} onChange={(e) => setForm({ ...form, vendorAddress: e.target.value })} /></Field>
            <Field label="Tax type" htmlFor="taxType">
              <Select id="taxType" value={form.taxType} onChange={(e) => setForm({ ...form, taxType: e.target.value })}>{PO_TAX_TYPE_CODES.map((k) => <option key={k} value={k}>{PO_TAX_TYPES[k]}</option>)}</Select>
            </Field>
            <Field label="QC type" htmlFor="qcType">
              <Select id="qcType" value={form.qcType} onChange={(e) => setForm({ ...form, qcType: e.target.value })}>{QC_TYPE_CODES.map((k) => <option key={k} value={k}>{QC_TYPES[k]}</option>)}</Select>
            </Field>
            <Field label="Ref no" htmlFor="refNo" hint="The vendor's quotation, or BY MAIL, VERBAL"><Input id="refNo" maxLength={60} value={form.refNo} onChange={(e) => setForm({ ...form, refNo: e.target.value })} /></Field>
            <Field label="Ref date" htmlFor="refDate"><Input id="refDate" type="date" value={form.refDate} onChange={(e) => setForm({ ...form, refDate: e.target.value })} /></Field>
            <Field label="Required by" htmlFor="requiredDate"><Input id="requiredDate" type="date" value={form.requiredDate} onChange={(e) => setForm({ ...form, requiredDate: e.target.value })} /></Field>
            <Field label="Delivery date" htmlFor="deliveryDate"><Input id="deliveryDate" type="date" value={form.deliveryDate} onChange={(e) => setForm({ ...form, deliveryDate: e.target.value })} /></Field>
            <Field label="Currency" htmlFor="currencyId">
              <RefSelect<Ref & { isActive?: boolean }> id="currencyId" endpoint="/masters/currencies" allowEmpty emptyLabel="INR" value={form.currencyId} label={(c) => c.code}
                current={d?.currency ? { ...d.currency, name: d.currency.code } : null} onChange={(v) => setForm({ ...form, currencyId: v ?? '' })} />
            </Field>
            {form.currencyId && (
              <Field label="Rate to INR" htmlFor="currencyRate" hint="Blank: the Currency Master's rate"><Input id="currencyRate" type="number" min={0} step="0.0001" value={form.currencyRate} onChange={(e) => setForm({ ...form, currencyRate: e.target.value })} /></Field>
            )}
            <Field label="Payment terms" htmlFor="paymentTermId">
              <RefSelect<Ref & { isActive?: boolean }> id="paymentTermId" endpoint="/masters/payment-terms" allowEmpty emptyLabel="None" value={form.paymentTermId} label={(p) => `${p.code} · ${p.name}`}
                current={d?.paymentTerm ?? null} onChange={(v) => setForm({ ...form, paymentTermId: v ?? '' })} />
            </Field>
            <Field label="Sales order" htmlFor="orderId" hint="The order this purchase serves">
              <RefSelect<DocRef & { isActive?: boolean }> id="orderId" endpoint="/orders" searchable allowEmpty emptyLabel="None (stock)" value={form.orderId} label={(o) => o.docNo}
                current={d?.order ?? null} onChange={(v) => setForm({ ...form, orderId: v ?? '' })} />
            </Field>
            <Field label="Machine details" htmlFor="machineDetails"><Input id="machineDetails" maxLength={500} value={form.machineDetails} onChange={(e) => setForm({ ...form, machineDetails: e.target.value })} /></Field>
          </Card>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-medium">Lines</h2>
              <Button type="button" variant="secondary" size="sm" onClick={() => setShowPending((s) => !s)}>{showPending ? 'Hide pending indents' : 'Pending indents'}</Button>
            </div>
            {showPending && <PendingPanel vendorId={form.vendorId} on={form.docDate} taken={form.lines.map((l) => l.indentLineId).filter(Boolean) as string[]}
              onAdd={(picked) => { setForm((f) => addPendingLines(f, picked)); setShowPending(false); }} />}
            {form.lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 border-b border-border pb-3 lg:grid-cols-[2fr_6rem_7rem_5rem_5rem_1fr_auto]">
                <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`} hint={l.indentLineId ? `Indent ${l.indentNo}: ${l.pending} left` : undefined}>
                  <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} label={(r) => `${r.code} · ${r.name}`}
                    disabled={!!l.indentLineId} current={l.itemId ? { id: l.itemId, code: l.itemLabel.split(' · ')[0], name: l.itemLabel.split(' · ').slice(1).join(' · ') } : null}
                    onChange={(v, row) => setLine(i, { itemId: v ?? '', itemLabel: row ? `${row.code} · ${row.name}` : '' })} />
                </Field>
                <Field label="Quantity" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                {!hide
                  ? <Field label="Rate" htmlFor={`rate-${i}`} hint="Blank: vendor price"><Input id={`rate-${i}`} type="number" min={0} step="0.0001" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field>
                  : <span className="text-xs text-muted-foreground">Rate from the price master</span>}
                <Field label="Disc %" htmlFor={`disc-${i}`}><Input id={`disc-${i}`} type="number" min={0} max={100} step="0.01" value={l.discPct} onChange={(e) => setLine(i, { discPct: e.target.value })} /></Field>
                <Field label="Days" htmlFor={`days-${i}`} hint="Delivery"><Input id={`days-${i}`} type="number" min={0} step="1" value={l.deliveryDays} onChange={(e) => setLine(i, { deliveryDays: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyPoLine()] })}>Add line</Button>
            <p className="text-xs text-muted-foreground">GST and totals are worked out when you save, from each item's HSN rate on the PO date.</p>
          </Card>

          <Card className="space-y-2">
            <h2 className="font-medium">Business terms</h2>
            {form.terms.map((t, i) => (
              <div key={i} className="grid items-end gap-2 sm:grid-cols-[14rem_1fr_auto]">
                <Field label={`Term head ${i + 1}`} htmlFor={`term-${i}`}><Input id={`term-${i}`} maxLength={100} value={t.head} onChange={(e) => setTerm(i, { head: e.target.value })} /></Field>
                <Field label="Text" htmlFor={`termText-${i}`}><Input id={`termText-${i}`} maxLength={1000} value={t.text} onChange={(e) => setTerm(i, { text: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, terms: form.terms.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, terms: [...form.terms, { head: '', text: '' }] })}>Add term</Button>
            <Field label="Remarks" htmlFor="remarks"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          {d?.reason && d.status === 'RJ' && <Alert tone="info">Rejected: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Record d={d} hide={hide} />}
    </>
  );
}

/** Approved indent lines not yet on a PO: tick and set the quantity (blank: what is left), then add them to the form. */
function PendingPanel({ vendorId, on, taken, onAdd }: { vendorId: string; on: string; taken: string[]; onAdd: (picked: { line: PendingLine; qty: string }[]) => void }) {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const res = useQuery({
    queryKey: ['po-pending-indents', vendorId, on],
    queryFn: () => api<Page<PendingLine>>(`${PATH}/pending-indents?pageSize=100${on ? `&on=${on}` : ''}${vendorId ? `&vendorId=${vendorId}` : ''}`),
  });
  const [picked, setPicked] = useState<Map<string, { line: PendingLine; qty: string }>>(new Map());
  const rows = (res.data?.items ?? []).filter((l) => !taken.includes(l.indentLineId));
  if (res.isLoading) return <Loading />;
  if (res.error) return <Alert>{errorText(res.error)}</Alert>;
  const tooMuch = [...picked.values()].find((p) => p.qty.trim() !== '' && !(Number(p.qty) > 0 && Number(p.qty) <= p.line.pending));
  return (
    <div className="space-y-2 rounded border border-border p-3" role="group" aria-label="Pending indents">
      {!rows.length ? <p className="text-sm text-muted-foreground">No approved indent lines are waiting for a purchase order.</p> : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground">
            <tr><th className="py-1">Pick</th><th>Indent</th><th>Order</th><th>Item</th><th className="text-right">Left</th><th>Suggested vendor</th>{!hide && vendorId && <th className="text-right">This vendor's rate</th>}<th>Quantity</th></tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.indentLineId} className="border-t border-border">
                <td className="py-1"><Checkbox aria-label={`Pick ${l.itemCode} of ${l.indentNo}`} checked={picked.has(l.indentLineId)}
                  onChange={(e) => setPicked((p) => { const n = new Map(p); if (e.target.checked) n.set(l.indentLineId, { line: l, qty: '' }); else n.delete(l.indentLineId); return n; })} /></td>
                <td className="font-mono text-xs">{l.indentNo}</td>
                <td>{l.orderNo ?? <SourceBadge source={l.source as 'MIN_STOCK'} />}</td>
                <td>{l.itemCode} · {l.itemName}</td>
                <td className="text-right">{formatNumber(l.pending)} {l.uom}</td>
                <td>{l.suggestedVendorName ?? '—'}{!hide && l.suggestedRate != null && <span className="text-xs text-muted-foreground"> @ {formatINR(l.suggestedRate)}</span>}</td>
                {!hide && vendorId && <td className="text-right">{l.vendorRate != null ? formatINR(l.vendorRate) : '—'}</td>}
                <td>{picked.has(l.indentLineId) && <Input aria-label={`Quantity of ${l.itemCode} to order`} type="number" min={0} step="0.0001" className="w-24" placeholder={String(l.pending)}
                  value={picked.get(l.indentLineId)!.qty} onChange={(e) => setPicked((p) => { const n = new Map(p); n.set(l.indentLineId, { line: l, qty: e.target.value }); return n; })} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tooMuch && <p className="text-sm text-muted-foreground">{tooMuch.line.itemCode}: at most {tooMuch.line.pending} is left.</p>}
      <Button type="button" size="sm" disabled={!picked.size || !!tooMuch} onClick={() => onAdd([...picked.values()])}>Add to PO{picked.size ? ` (${picked.size})` : ''}</Button>
    </div>
  );
}

function Actions({ d, onDone }: { d: Po; onDone: (r: Po) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<PoAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: PoAct) => api<Po>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = poActions(user, d.status, d.received);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => ((PO_REASON_ACTIONS as readonly string[]).includes(a) ? setAsking(a) : act.mutate(a))}>{PO_ACT_LABEL[a]}</Button>)}
        {d.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for {d.waitingFor ?? 'approval'}{d.approvalStep ? ` (step ${d.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
        {d.status === 'AU' && <span className="text-xs text-muted-foreground">Authorised: send it to the vendor. Cancelling gives its quantity back to the indents and the shortage list.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{PO_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ d, hide }: { d: Po; hide: boolean }) {
  const money = (v?: string) => `${d.currency ? `${d.currency.code} ` : ''}${formatNumber(v ?? 0)}`;
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="PO number">{d.docNo}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Vendor">{d.vendor.name}<span className="block text-xs text-muted-foreground">{d.vendorGstin ? `GSTIN ${d.vendorGstin}` : 'No GSTIN'}{d.vendorAddress ? ` · ${d.vendorAddress}` : ''}</span></Info>
        <Info label="Type">{PO_TYPES[d.poType as PoType] ?? d.poType} · {PO_TAX_TYPES[d.taxType as PoTaxType] ?? d.taxType}{d.taxType === 'GST' ? (d.intraState ? ' (CGST and SGST)' : ' (IGST)') : ''}</Info>
        <Info label="Ref">{d.refNo ?? '—'}{d.refDate ? `, ${formatDate(d.refDate)}` : ''}</Info>
        <Info label="Required by">{d.requiredDate ? formatDate(d.requiredDate) : '—'}</Info>
        <Info label="Delivery date">{d.deliveryDate ? formatDate(d.deliveryDate) : '—'}</Info>
        <Info label="QC type">{QC_TYPES[d.qcType as keyof typeof QC_TYPES] ?? d.qcType}</Info>
        <Info label="Currency">{d.currency ? `${d.currency.code} at ${formatNumber(d.currencyRate)}` : 'INR'}</Info>
        <Info label="Payment terms">{d.paymentTerm ? `${d.paymentTerm.code} · ${d.paymentTerm.name}` : '—'}</Info>
        <Info label="Sales order">{d.order ? <Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link> : 'None (stock)'}{d.order && <span className="block text-xs text-muted-foreground">{d.order.party.name}</span>}</Info>
        <Info label="Machine details">{d.machineDetails ?? '—'}</Info>
        <Info label="Entered by">{d.enteredByName ?? d.createdByName ?? '—'}</Info>
        <Info label="Authorised by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
        {d.status === 'CN' && <Info label="Cancelled">{d.cancelledByName ?? '—'}, {formatDateTime(d.cancelledAt)}: {d.reason}</Info>}
        {d.status === 'RJ' && d.reason && <Info label="Rejected because">{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Indent</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2 text-right">Received</th>
              {!hide && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Disc %</th><th className="px-3 py-2 text-right">Amount</th></>}
              <th className="px-3 py-2 text-right">GST %</th><th className="px-3 py-2">Due</th>
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.hsn && <span className="block text-xs text-muted-foreground">HSN {l.hsn.code}</span>}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                <td className="px-3 py-2">{l.indentLine ? <Link className="font-mono text-xs underline" to={`/purchase/indents/${l.indentLine.doc.id}`}>{l.indentLine.doc.docNo}</Link> : '—'}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right">{formatNumber(l.grnQty)}</td>
                {!hide && <><td className="px-3 py-2 text-right">{formatNumber(l.rate ?? 0)}</td><td className="px-3 py-2 text-right">{Number(l.discPct) ? formatNumber(l.discPct) : '—'}</td><td className="px-3 py-2 text-right">{formatNumber(l.amount ?? 0)}</td></>}
                <td className="px-3 py-2 text-right">{l.taxCategory === 'TAXABLE' ? formatNumber(l.gstRate) : l.taxCategory.replace('_', ' ').toLowerCase()}</td>
                <td className="px-3 py-2">{l.dueDate ? formatDate(l.dueDate) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2">
        {!hide && (
          <Card className="text-sm" >
            <h2 className="mb-2 font-medium">Tax</h2>
            {d.taxSummary?.length ? (
              <table className="w-full"><tbody>{d.taxSummary.map((t) => <tr key={`${t.title}${t.ratePct}`}><td>{t.title} {formatNumber(t.ratePct)} %</td><td className="text-right">{money(String(t.amount))}</td></tr>)}</tbody></table>
            ) : <p className="text-muted-foreground">No GST on this purchase order.</p>}
          </Card>
        )}
        <Card className="text-sm" >
          <h2 className="mb-2 font-medium">Totals</h2>
          <dl className="grid grid-cols-2 gap-1" aria-label="PO totals">
            <dt>Total quantity</dt><dd className="text-right">{formatNumber(d.totalQty)}</dd>
            {!hide && <>
              <dt>Sub total</dt><dd className="text-right">{money(d.subTotal)}</dd>
              <dt>Discount</dt><dd className="text-right">{money(d.discountTotal)}</dd>
              <dt>Taxable value</dt><dd className="text-right">{money(d.taxableTotal)}</dd>
              {Number(d.nonTaxableTotal) > 0 && <><dt>Not taxable</dt><dd className="text-right">{money(d.nonTaxableTotal)}</dd></>}
              <dt>Tax</dt><dd className="text-right">{money(d.taxTotal)}</dd>
              <dt className="font-medium">Grand total</dt><dd className="text-right font-medium">{money(d.grandTotal)}</dd>
              {d.currency && <><dt>In INR</dt><dd className="text-right">{formatINR(d.baseTotal)}</dd></>}
            </>}
          </dl>
        </Card>
      </div>
      {!!d.terms?.length && (
        <Card className="text-sm">
          <h2 className="mb-2 font-medium">Business terms</h2>
          <dl className="grid gap-1 sm:grid-cols-[14rem_1fr]">{d.terms.map((t, i) => <Fragment key={i}><dt className="font-medium">{t.head}</dt><dd>{t.text}</dd></Fragment>)}</dl>
        </Card>
      )}
    </div>
  );
}
