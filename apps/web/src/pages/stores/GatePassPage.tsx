import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GATE_PASS_KIND_CODES, GATE_PASS_KINDS, GATE_PASS_STATUS_LABEL, gatePassActionRefusal, GatePassKind } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from './openingStockForm';
import { DocActions } from './DocActions';
import { emptyGatePassForm, emptyGatePassLine, formFromGatePass, GatePass, gatePassActions, gatePassBody, GatePassForm, gatePassFormProblem } from './grnForm';
import { DocStatusBadge, Ref } from './storesUi';

const PATH = '/stores/gate-passes';

/**
 * /stores/gate-passes/new and /:id: the form while a draft or rejected (kind, party, godown, purpose, expected return
 * date for a returnable pass, item lines), otherwise the record with its actions, what came back and on which GRN.
 */
export default function GatePassPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['gate-passes', id], queryFn: () => api<GatePass>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.gate_pass.create') : !!d && can(user, 'sto.gate_pass.edit') && !gatePassActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<GatePassForm>(emptyGatePassForm());
  useEffect(() => { if (d) setForm(formFromGatePass(d)); }, [d]);
  const setLine = (i: number, patch: Partial<GatePassForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const done = async (r: GatePass) => {
    qc.setQueryData(['gate-passes', r.id], r);
    await qc.invalidateQueries({ queryKey: ['gate-passes'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['stock-statement'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = gatePassFormProblem(form);
  const save = useMutation({ mutationFn: () => api<GatePass>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: gatePassBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who submitted it cannot approve it.`
    : d?.status === 'AU' && d.kind === 'RGP' ? 'Goods come back on a GRN of voucher type Return gate pass (Pending gate pass on the GRN form).' : null;

  return (
    <>
      <PageHeader title={isNew ? 'New gate pass' : `Gate pass ${d!.docNo}`} description={d ? `${GATE_PASS_KINDS[d.kind]} · ${d.branch.name}` : 'Goods leaving the premises without a sale'}
        actions={d && <><DocStatusBadge status={d.status} labels={GATE_PASS_STATUS_LABEL} /><PrintButton doc="gate-passes" id={d.id} /></>} />
      {d && <DocActions path={PATH} d={d} available={gatePassActions(user, d)} note={note} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Kind" htmlFor="kind" hint={isNew ? 'Each kind has its own number series' : 'Fixed once saved'}>
              <Select id="kind" disabled={!isNew} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as GatePassKind, expectedReturnDate: '' })}>
                {GATE_PASS_KIND_CODES.map((k) => <option key={k} value={k}>{GATE_PASS_KINDS[k]}</option>)}
              </Select>
            </Field>
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            {form.kind === 'RGP' && <Field label="Expected back on" htmlFor="expectedReturnDate"><Input id="expectedReturnDate" type="date" value={form.expectedReturnDate} onChange={(e) => setForm({ ...form, expectedReturnDate: e.target.value })} /></Field>}
            <Field label="Party (vendor or job worker)" htmlFor="partyId">
              <RefSelect<Ref> id="partyId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.partyId} label={(p) => `${p.code} · ${p.name}`} current={d?.party} onChange={(v) => setForm({ ...form, partyId: v ?? '' })} />
            </Field>
            <Field label="From godown" htmlFor="godownId">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} value={form.godownId} label={(g) => `${g.code} · ${g.name}`} current={d?.godown} onChange={(v) => setForm({ ...form, godownId: v ?? '' })} />
            </Field>
            <Field label="Purpose" htmlFor="purpose" hint="Job work, repair, trial, scrap sale..."><Input id="purpose" maxLength={200} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} /></Field>
            <Field label="Vehicle no" htmlFor="vehicleNo"><Input id="vehicleNo" maxLength={30} value={form.vehicleNo} onChange={(e) => setForm({ ...form, vehicleNo: e.target.value })} /></Field>
            <Field label="Party address" htmlFor="partyAddress" className="sm:col-span-2"><Input id="partyAddress" maxLength={500} value={form.partyAddress} onChange={(e) => setForm({ ...form, partyAddress: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            <p className="text-xs text-muted-foreground">Unit and HSN code come from the item. Goods leave from usable stock in the godown when the pass is approved.</p>
            {form.lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 lg:grid-cols-[2fr_1fr_8rem_2fr_auto]">
                <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`}>
                  <RefSelect<Ref> id={`item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} value={l.itemId} searchable label={(r) => `${r.code} · ${r.name}`}
                    current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                </Field>
                <Field label="Location" htmlFor={`location-${i}`}>
                  <RefSelect<Ref> id={`location-${i}`} endpoint="/masters/locations" filter={{ godownId: form.godownId || undefined }} value={l.locationId} allowEmpty emptyLabel="Whole godown"
                    label={(x) => `${x.code} · ${x.name}`} current={d?.lines.find((x) => x.locationId === l.locationId)?.location ?? null} onChange={(v) => setLine(i, { locationId: v ?? '' })} />
                </Field>
                <Field label="Quantity" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyGatePassLine()] })}>Add line</Button>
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
            <Info label="Party">{d.party.name}</Info>
            <Info label="From godown">{d.godown.code}</Info>
            <Info label="Purpose">{d.purpose ?? '—'}</Info>
            {d.kind === 'RGP' && <Info label="Expected back">{formatDate(d.expectedReturnDate)}{d.overdue ? ' (overdue)' : ''}</Info>}
            {d.kind === 'RGP' && <Info label="Still out">{formatNumber(d.pendingReturn)}</Info>}
            {!hide && <Info label="Value">{formatINR(d.totalValue)}</Info>}
            <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
            <Info label="Authorised by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">HSN</th><th className="px-3 py-2">Location</th><th className="px-3 py-2 text-right">Qty</th>
                  {d.kind === 'RGP' && <><th className="px-3 py-2 text-right">Returned</th><th className="px-3 py-2">Return GRNs</th></>}{!hide && <th className="px-3 py-2 text-right">Value</th>}</tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.id} className="border-t border-border">
                    <td className="px-3 py-2">{l.seq}</td>
                    <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                    <td className="px-3 py-2">{l.hsn?.code ?? '—'}</td>
                    <td className="px-3 py-2">{l.location?.code ?? 'Whole godown'}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.uom.code}</td>
                    {d.kind === 'RGP' && <>
                      <td className="px-3 py-2 text-right">{formatNumber(l.returnedQty)}</td>
                      <td className="px-3 py-2">{l.grnLines.map((g) => <Link key={g.doc.id} className="mr-2 font-mono text-xs underline" to={`/stores/grn/${g.doc.id}`}>{g.doc.docNo}</Link>)}</td>
                    </>}
                    {!hide && <td className="px-3 py-2 text-right">{formatINR(l.value)}</td>}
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
