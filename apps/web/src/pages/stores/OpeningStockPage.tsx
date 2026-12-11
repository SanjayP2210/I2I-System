import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OPENING_STOCK_REASON_ACTIONS, openingStockActionRefusal, STOCK_TYPE_CODES, STOCK_TYPES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { emptyLine, emptyOpeningForm, formFromOpening, hidesCost, OPENING_ACT_LABEL, OpeningAct, openingActions, openingBody, OpeningForm } from './openingStockForm';
import { OpeningStock, OpeningStockBadge, Ref, StockTypeBadge } from './storesUi';

type ItemRef = Ref & { uom?: { code: string } | null };
const PATH = '/stores/opening-stock';

/**
 * /stores/opening-stock/new and /stores/opening-stock/:id: the form while a draft or rejected (lines by item, godown,
 * location, stock type, quantity and rate), otherwise the record with its actions. Approval posts the stock.
 */
export default function OpeningStockPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['opening-stock', id], queryFn: () => api<OpeningStock>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.opening_stock.create') : !!d && can(user, 'sto.opening_stock.edit') && !openingStockActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<OpeningForm>(emptyOpeningForm());
  useEffect(() => { if (d) setForm(formFromOpening(d)); }, [d]);
  const setLine = (i: number, patch: Partial<OpeningForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const done = async (r: OpeningStock) => {
    qc.setQueryData(['opening-stock', r.id], r);
    await qc.invalidateQueries({ queryKey: ['opening-stock'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['stock-statement'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const body = openingBody(form, hide, d?.rowVersion);
  const save = useMutation({ mutationFn: () => api<OpeningStock>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: body }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;

  return (
    <>
      <PageHeader title={isNew ? 'New opening stock' : `Opening stock ${d!.docNo ?? '(not posted yet)'}`}
        description={d ? `${d.branch.name} · voucher type ${d.voucherType.name}` : 'Stock on hand at the start of the year or at go-live, by item, godown and location'}
        actions={d && <OpeningStockBadge status={d.status} />} />
      {d && <Actions d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate" hint="Usually the first day of the financial year"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-2"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            {form.lines.map((l, i) => (
              <div key={i} className={`grid items-end gap-2 ${hide ? 'lg:grid-cols-[2fr_1fr_1fr_9rem_7rem_auto]' : 'lg:grid-cols-[2fr_1fr_1fr_9rem_7rem_7rem_auto]'}`}>
                <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`}>
                  <RefSelect<ItemRef> id={`item-${i}`} endpoint="/masters/items" value={l.itemId} searchable label={(r) => `${r.code} · ${r.name}`}
                    current={d?.lines.find((x) => x.itemId === l.itemId)?.item} onChange={(v) => setLine(i, { itemId: v ?? '' })} />
                </Field>
                <Field label="Godown" htmlFor={`godown-${i}`}>
                  <RefSelect<Ref> id={`godown-${i}`} endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} value={l.godownId} label={(g) => `${g.code} · ${g.name}`}
                    current={d?.lines.find((x) => x.godownId === l.godownId)?.godown} onChange={(v) => setLine(i, { godownId: v ?? '', locationId: '' })} />
                </Field>
                <Field label="Location" htmlFor={`location-${i}`}>
                  <RefSelect<Ref> id={`location-${i}`} endpoint="/masters/locations" filter={{ godownId: l.godownId || undefined }} value={l.locationId} allowEmpty emptyLabel="Whole godown"
                    label={(x) => `${x.code} · ${x.name}`} current={d?.lines.find((x) => x.locationId === l.locationId)?.location ?? null} onChange={(v) => setLine(i, { locationId: v ?? '' })} />
                </Field>
                <Field label="Stock type" htmlFor={`type-${i}`}>
                  <Select id={`type-${i}`} value={l.stockType} onChange={(e) => setLine(i, { stockType: e.target.value })}>
                    {STOCK_TYPE_CODES.map((t) => <option key={t} value={t}>{STOCK_TYPES[t]}</option>)}
                  </Select>
                </Field>
                <Field label="Quantity" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                {!hide && <Field label="Rate" htmlFor={`rate-${i}`} hint="Blank: purchase rate"><Input id={`rate-${i}`} type="number" min={0} step="0.0001" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} /></Field>}
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyLine(form.lines[form.lines.length - 1]?.godownId)] })}>Add line</Button>
          </Card>
          {d?.reason && <Alert tone="info">Rejected: {d.reason}</Alert>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !body.lines.length}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Record d={d} hide={hide} />}
    </>
  );
}

function Actions({ d, onDone }: { d: OpeningStock; onDone: (r: OpeningStock) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<OpeningAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: OpeningAct) => api<OpeningStock>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = openingActions(user, d.status);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => ((OPENING_STOCK_REASON_ACTIONS as readonly string[]).includes(a) ? setAsking(a) : act.mutate(a))}>{OPENING_ACT_LABEL[a]}</Button>)}
        {d.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{d.approvalStep ? ` (step ${d.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
        {d.status === 'AU' && <span className="text-xs text-muted-foreground">Cancelling a posted entry takes its stock back out (refused when the stock is already used).</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{OPENING_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ d, hide }: { d: OpeningStock; hide: boolean }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given on approval'}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Total quantity">{formatNumber(d.totalQty)}</Info>
        {!hide && <Info label="Total value">{formatINR(d.totalValue)}</Info>}
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Posted by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Godown</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Stock type</th>
              <th className="px-3 py-2 text-right">Qty</th>{!hide && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Value</th></>}
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">{l.item.code}: {l.item.name}</td>
                <td className="px-3 py-2">{l.godown.code}</td>
                <td className="px-3 py-2">{l.location ? `${l.location.code}${l.location.isRejected ? ' (rejected stock)' : ''}` : 'Whole godown'}</td>
                <td className="px-3 py-2"><StockTypeBadge type={l.stockType} /></td>
                <td className="px-3 py-2 text-right">{formatNumber(l.qty)} {l.item.uom?.code}</td>
                {!hide && <><td className="px-3 py-2 text-right">{formatINR(l.rate)}</td><td className="px-3 py-2 text-right">{formatINR(l.value)}</td></>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
