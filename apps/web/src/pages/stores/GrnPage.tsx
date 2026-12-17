import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GRN_STATUS_LABEL, GRN_VOUCHER_CODES, GRN_VOUCHERS, grnActionRefusal, GrnVoucher } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from './openingStockForm';
import { DocActions } from './DocActions';
import {
  emptyGrnForm, emptyGrnLine, formFromGrn, Grn, grnActions, grnBody, GrnForm, grnFormProblem, lineNet, linesFromGatePass, linesFromPo, PendingGpLine, PendingPoLine,
} from './grnForm';
import { DocStatusBadge, Ref, StockTypeBadge } from './storesUi';

const PATH = '/stores/grn';

/**
 * /stores/grn/new and /:id (08 Goods Receipt Note; 12 Stores "Goods Receive Note form"): the form while a draft or
 * rejected (header with vendor, reference, transport and godown; lines from Pending PO items or Pending gate pass, or
 * typed without a PO with a reason), otherwise the record with its actions. Approval posts the goods on QC hold.
 */
export default function GrnPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['grn', id], queryFn: () => api<Grn>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.grn.create') : !!d && can(user, 'sto.grn.edit') && !grnActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<GrnForm>(emptyGrnForm());
  const [panel, setPanel] = useState(false);
  useEffect(() => { if (d) setForm(formFromGrn(d)); }, [d]);
  const set = (patch: Partial<GrnForm>) => setForm((f) => ({ ...f, ...patch }));
  const setLine = (i: number, patch: Partial<GrnForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const pendingUrl = form.voucher === 'GRG' ? `${PATH}/pending-gate-pass?partyId=${form.vendorId}` : `${PATH}/pending-po?vendorId=${form.vendorId}`;
  const pending = useQuery({
    queryKey: ['grn-pending-lines', form.voucher, form.vendorId, id],
    queryFn: () => api<Page<PendingPoLine & PendingGpLine>>(`${pendingUrl}&pageSize=100${isNew ? '' : `&grnId=${id}`}`),
    enabled: panel && !!form.vendorId && form.voucher !== 'REP',
  });
  const done = async (r: Grn) => {
    qc.setQueryData(['grn', r.id], r);
    await qc.invalidateQueries({ queryKey: ['grn'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    for (const k of ['grn-pending', 'stock-statement', 'po-lines', 'purchase-orders', 'gate-passes']) await qc.invalidateQueries({ queryKey: [k] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = grnFormProblem(form);
  const save = useMutation({ mutationFn: () => api<Grn>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: grnBody(form, hide, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;
  const text = (k: keyof GrnForm, label: string, max = 60, type = 'text') => (
    <Field label={label} htmlFor={k}><Input id={k} type={type} maxLength={max} value={form[k] as string} onChange={(e) => set({ [k]: e.target.value } as Partial<GrnForm>)} /></Field>
  );
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who submitted it cannot approve it.`
    : d?.status === 'AU' ? 'The goods are on QC hold: they cannot be issued or dispatched until QC accepts them. Cancel is refused once QC acts on them.' : null;

  return (
    <>
      <PageHeader title={isNew ? 'New goods receipt note' : `GRN ${d!.docNo}`} description={d ? `${d.voucherType.name} · ${d.branch.name}` : 'Goods received by Stores, on QC hold until QC accepts them'}
        actions={d && <><DocStatusBadge status={d.status} labels={GRN_STATUS_LABEL} /><PrintButton doc="grn" id={d.id} /></>} />
      {d && <DocActions path={PATH} d={d} available={grnActions(user, d)} note={note} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-4">
            <Field label="Voucher type" htmlFor="voucher">
              <Select id="voucher" value={form.voucher} onChange={(e) => set({ voucher: e.target.value as GrnVoucher, lines: [] })}>
                {GRN_VOUCHER_CODES.filter((v) => (v !== 'SRN' && v !== 'CHR') || form.voucher === v).map((v) => <option key={v} value={v}>{GRN_VOUCHERS[v]}</option>)}
              </Select>
            </Field>
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
            <Field label={form.voucher === 'GRN' ? 'Vendor' : 'Party'} htmlFor="vendorId" className="sm:col-span-2">
              <RefSelect<Ref> id="vendorId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.vendorId} label={(p) => `${p.code} · ${p.name}`} current={d?.vendor}
                onChange={(v) => set({ vendorId: v ?? '', lines: form.lines.filter((l) => !l.poLineId && !l.gatePassLineId) })} />
            </Field>
            <Field label="Godown" htmlFor="godownId">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} value={form.godownId} label={(g) => `${g.code} · ${g.name}`} current={d?.godown} onChange={(v) => set({ godownId: v ?? '' })} />
            </Field>
            <Field label="Currency" htmlFor="currencyId" hint="A GRN against a PO is in the PO's currency">
              <RefSelect<Ref> id="currencyId" endpoint="/masters/currencies" value={form.currencyId} allowEmpty emptyLabel="INR" label={(c) => c.code} current={d?.currency ? { id: d.currencyId!, code: d.currency.code, name: d.currency.code } : null} onChange={(v) => set({ currencyId: v ?? '' })} />
            </Field>
            {text('refNo', 'Ref no (vendor invoice or challan)')}
            {text('refDate', 'Ref date', 10, 'date')}
            {text('challanNo', 'Challan no')}
            {text('gateEntryNo', 'Gate entry no')}
            {text('transporter', 'Transporter', 120)}
            {text('vehicleNo', 'Vehicle no', 30)}
            {text('driverName', 'Driver', 120)}
            {text('lrNo', 'LR no')}
            {text('lrDate', 'LR date', 10, 'date')}
            {text('department', 'Department')}
            <Field label="Vendor address" htmlFor="vendorAddress" className="sm:col-span-2"><Input id="vendorAddress" maxLength={500} value={form.vendorAddress} onChange={(e) => set({ vendorAddress: e.target.value })} /></Field>
            {form.voucher === 'GRN' && form.lines.some((l) => l.itemId && !l.poLineId) && (
              <Field label="Reason for receiving without a PO" htmlFor="noPoReason" className="sm:col-span-2"><Input id="noPoReason" maxLength={500} value={form.noPoReason} onChange={(e) => set({ noPoReason: e.target.value })} /></Field>
            )}
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-4"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
          </Card>

          {form.voucher !== 'REP' && (
            <Card className="space-y-2">
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="secondary" disabled={!form.vendorId} onClick={() => setPanel(!panel)}>{form.voucher === 'GRG' ? 'Pending gate pass' : 'Pending PO items'}</Button>
                {!form.vendorId && <span className="text-xs text-muted-foreground">Choose the {form.voucher === 'GRN' ? 'vendor' : 'party'} first.</span>}
              </div>
              {panel && pending.data && (
                pending.data.items.length ? (
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1">{form.voucher === 'GRG' ? 'Gate pass' : 'PO'}</th><th>Item</th><th className="text-right">Ordered or sent</th><th className="text-right">Pending</th><th /></tr></thead>
                    <tbody>
                      {pending.data.items.map((p) => (
                        <tr key={p.poLineId ?? p.gatePassLineId} className="border-t border-border">
                          <td className="py-1 font-mono text-xs">{p.poNo ?? p.gatePassNo}</td><td>{p.itemCode} · {p.itemName}</td>
                          <td className="text-right">{formatNumber(p.qty)} {p.uom}</td><td className="text-right">{formatNumber(p.pending)}</td>
                          <td className="text-right"><Button type="button" size="sm" variant="ghost" onClick={() => setForm(form.voucher === 'GRG' ? linesFromGatePass(form, [p]) : linesFromPo(form, [p]))}>Add</Button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p className="text-sm text-muted-foreground">Nothing pending for this {form.voucher === 'GRG' ? 'party' : 'vendor'}.</p>
              )}
            </Card>
          )}

          <Card className="space-y-3">
            {form.lines.map((l, i) => {
              const linked = !!(l.poLineId || l.gatePassLineId || l.returnLineId || l.challanLineId);
              return (
                <div key={i} className="grid items-end gap-2 lg:grid-cols-[2fr_1fr_6rem_6rem_7rem_7rem_7rem_auto]">
                  <Field label={`Item, line ${i + 1}${l.ref ? ` (${l.ref})` : ''}`} htmlFor={`item-${i}`}>
                    {linked ? <Input id={`item-${i}`} disabled value={l.label} /> : (
                      <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} label={(r) => `${r.code} · ${r.name}`}
                        current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                    )}
                  </Field>
                  <Field label="Location" htmlFor={`location-${i}`}>
                    <RefSelect<Ref> id={`location-${i}`} endpoint="/masters/locations" filter={{ godownId: form.godownId || undefined }} value={l.locationId} allowEmpty emptyLabel="Whole godown"
                      label={(x) => `${x.code} · ${x.name}`} current={d?.lines.find((x) => x.locationId === l.locationId)?.location ?? null} onChange={(v) => setLine(i, { locationId: v ?? '' })} />
                  </Field>
                  <Field label="Pkg nos" htmlFor={`pkg-${i}`}><Input id={`pkg-${i}`} maxLength={60} value={l.pkgNos} onChange={(e) => setLine(i, { pkgNos: e.target.value })} /></Field>
                  <Field label="Pkg qty" htmlFor={`pkgq-${i}`}><Input id={`pkgq-${i}`} type="number" min={0} value={l.pkgQty} onChange={(e) => setLine(i, { pkgQty: e.target.value })} /></Field>
                  <Field label="Received" htmlFor={`recv-${i}`}><Input id={`recv-${i}`} type="number" min={0} step="0.0001" value={l.receivedQty} onChange={(e) => setLine(i, { receivedQty: e.target.value })} /></Field>
                  <Field label="Rejected" htmlFor={`rej-${i}`} hint={`Takes in ${formatNumber(lineNet(l))}`}><Input id={`rej-${i}`} type="number" min={0} step="0.0001" value={l.rejectedQty} onChange={(e) => setLine(i, { rejectedQty: e.target.value })} /></Field>
                  {hide ? <span /> : (
                    <Field label="Rate" htmlFor={`rate-${i}`} hint={linked ? 'From the PO or pass' : 'Blank: purchase rate'}>
                      <Input id={`rate-${i}`} type="number" min={0} step="0.0001" disabled={linked} value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} />
                    </Field>
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
                </div>
              );
            })}
            {form.voucher !== 'GRG' && <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyGrnLine()] })}>Add line without a PO</Button>}
          </Card>
          {d?.reason && <Alert tone="info">Rejected: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && (
        <div className="mt-4 max-w-6xl space-y-4">
          <Card className="grid gap-3 text-sm sm:grid-cols-4">
            <Info label="Date">{formatDate(d.docDate)}</Info>
            <Info label="Vendor">{d.vendor.name}</Info>
            <Info label="Godown">{d.godown.code}</Info>
            <Info label="PO">{d.po ? <Link className="underline" to={`/purchase/orders/${d.po.id}`}>{d.po.docNo}</Link> : '—'}</Info>
            <Info label="Ref no and date">{d.refNo ?? '—'}{d.refDate ? `, ${formatDate(d.refDate)}` : ''}</Info>
            <Info label="Gate entry / challan">{d.gateEntryNo ?? '—'} / {d.challanNo ?? '—'}</Info>
            <Info label="Transport">{[d.transporter, d.vehicleNo, d.driverName].filter(Boolean).join(', ') || '—'}</Info>
            <Info label="LR">{d.lrNo ?? '—'}{d.lrDate ? `, ${formatDate(d.lrDate)}` : ''}</Info>
            <Info label="Received / rejected / taken in">{formatNumber(d.totalReceived)} / {formatNumber(d.totalRejected)} / {formatNumber(d.totalQty)}</Info>
            {!hide && <Info label="Amount">{d.currency?.code ?? 'INR'} {formatINR(d.totalAmount)}</Info>}
            {d.noPoReason && <Info label="Without a PO because">{d.noPoReason}</Info>}
            <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
            <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item and part code</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Stock type</th><th className="px-3 py-2">Pkg</th>
                  <th className="px-3 py-2 text-right">Received</th><th className="px-3 py-2 text-right">Rejected</th><th className="px-3 py-2 text-right">Pending</th><th className="px-3 py-2">PO or gate pass</th>
                  <th className="px-3 py-2 text-right">Waiting for QC</th>{!hide && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Amount</th></>}</tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="px-3 py-2">{l.seq}</td>
                    <td className="px-3 py-2"><span className="font-mono text-xs">{l.item.code}</span> · {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                    <td className="px-3 py-2">{l.location?.code ?? 'Whole godown'}</td>
                    <td className="px-3 py-2"><StockTypeBadge type={l.stockType as 'QC_HOLD'} /></td>
                    <td className="px-3 py-2">{[l.pkgNos, l.pkgQty && formatNumber(l.pkgQty)].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.receivedQty)} {l.uom.code}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.rejectedQty)}</td>
                    <td className="px-3 py-2 text-right">{l.poLineId || l.gatePassLineId ? formatNumber(l.pendingQty) : '—'}</td>
                    <td className="px-3 py-2">{l.poLine ? <Link className="font-mono text-xs underline" to={`/purchase/orders/${l.poLine.doc.id}`}>{l.poLine.doc.docNo}</Link>
                      : l.gatePassLine ? <Link className="font-mono text-xs underline" to={`/stores/gate-passes/${l.gatePassLine.doc.id}`}>{l.gatePassLine.doc.docNo}</Link>
                      : l.salesReturnLine ? <Link className="font-mono text-xs underline" to={`/service/returns/${l.salesReturnLine.doc.id}`}>{l.salesReturnLine.doc.docNo}</Link>
                      : l.challanLine ? <Link className="font-mono text-xs underline" to={`/dispatch/challans/${l.challanLine.doc.id}`}>{l.challanLine.doc.docNo}</Link> : '—'}</td>
                    <td className="px-3 py-2 text-right">{d.status === 'AU' ? formatNumber(l.qcPending) : '—'}</td>
                    {!hide && <><td className="px-3 py-2 text-right">{formatINR(l.rate)}</td><td className="px-3 py-2 text-right">{formatINR(l.amount)}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}
