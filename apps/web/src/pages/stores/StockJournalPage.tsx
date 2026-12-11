import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { JOURNAL_DIRECTIONS, OPENING_STOCK_REASON_ACTIONS, STOCK_TYPE_CODES, STOCK_TYPES, stockJournalActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from './openingStockForm';
import {
  emptyJournalForm, emptyJournalLine, formFromJournal, JOURNAL_ACT_LABEL, JournalAct, journalActions, journalBody, JournalForm, journalFormProblem, StockJournal,
} from './stockJournalForm';
import { OpeningStockBadge, Ref, StockTypeBadge } from './storesUi';

type ItemRef = Ref & { uom?: { code: string } | null };
const PATH = '/stores/stock-journal';

/**
 * /stores/stock-journal/new and /stores/stock-journal/:id: the form while a draft or rejected (reason; lines by item,
 * godown, location, stock type, increase or decrease, quantity and, for an increase, rate), otherwise the record with
 * its actions. The last approval numbers it and posts it through the "adjusts" voucher type.
 */
export default function StockJournalPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['stock-journal', id], queryFn: () => api<StockJournal>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'sto.stock_journal.create') : !!d && can(user, 'sto.stock_journal.edit') && !stockJournalActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<JournalForm>(emptyJournalForm());
  useEffect(() => { if (d) setForm(formFromJournal(d)); }, [d]);
  const setLine = (i: number, patch: Partial<JournalForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const done = async (r: StockJournal) => {
    qc.setQueryData(['stock-journal', r.id], r);
    await qc.invalidateQueries({ queryKey: ['stock-journal'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['stock-statement'] });
    await qc.invalidateQueries({ queryKey: ['item-ledger'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const body = journalBody(form, hide, d?.rowVersion);
  const problem = journalFormProblem(form);
  const save = useMutation({ mutationFn: () => api<StockJournal>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: body }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const branchId = user?.context.branch?.id;

  return (
    <>
      <PageHeader title={isNew ? 'New stock journal' : `Stock journal ${d!.docNo ?? '(not posted yet)'}`}
        description={d ? `${d.branch.name} · voucher type ${d.voucherType.name}` : 'Increase or decrease stock with a reason, item by item'}
        actions={d && <OpeningStockBadge status={d.status} />} />
      {d && <Actions d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Reason for the adjustment" htmlFor="adjustReason" className="sm:col-span-2" hint="For example: physical count difference, damaged in store, found stock">
              <Input id="adjustReason" maxLength={500} value={form.adjustReason} onChange={(e) => setForm({ ...form, adjustReason: e.target.value })} />
            </Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          <Card className="space-y-3">
            {form.lines.map((l, i) => (
              <div key={i} className={`grid items-end gap-2 ${hide ? 'lg:grid-cols-[2fr_1fr_1fr_8rem_8rem_7rem_auto]' : 'lg:grid-cols-[2fr_1fr_1fr_8rem_8rem_7rem_7rem_auto]'}`}>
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
                <Field label="Increase or decrease" htmlFor={`dir-${i}`}>
                  <Select id={`dir-${i}`} value={l.direction} onChange={(e) => setLine(i, { direction: e.target.value as '1' | '-1' })}>
                    {(['1', '-1'] as const).map((k) => <option key={k} value={k}>{JOURNAL_DIRECTIONS[k]}</option>)}
                  </Select>
                </Field>
                <Field label="Quantity" htmlFor={`qty-${i}`}><Input id={`qty-${i}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></Field>
                {!hide && (
                  <Field label="Rate" htmlFor={`rate-${i}`} hint={l.direction === '1' ? 'Blank: purchase rate' : 'At stock cost'}>
                    <Input id={`rate-${i}`} type="number" min={0} step="0.0001" disabled={l.direction !== '1'} value={l.direction === '1' ? l.rate : ''} onChange={(e) => setLine(i, { rate: e.target.value })} />
                  </Field>
                )}
                <Button type="button" variant="ghost" size="sm" disabled={form.lines.length < 2} onClick={() => setForm({ ...form, lines: form.lines.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, lines: [...form.lines, emptyJournalLine(form.lines[form.lines.length - 1]?.godownId)] })}>Add line</Button>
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
      {d && <Record d={d} hide={hide} />}
    </>
  );
}

function Actions({ d, onDone }: { d: StockJournal; onDone: (r: StockJournal) => void }) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<JournalAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: JournalAct) => api<StockJournal>(`${PATH}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = journalActions(user, d.status);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => ((OPENING_STOCK_REASON_ACTIONS as readonly string[]).includes(a) ? setAsking(a) : act.mutate(a))}>{JOURNAL_ACT_LABEL[a]}</Button>)}
        {d.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{d.approvalStep ? ` (step ${d.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
        {d.status === 'AU' && <span className="text-xs text-muted-foreground">Cancelling a posted journal reverses its stock (refused when stock it added is already used).</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{JOURNAL_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ d, hide }: { d: StockJournal; hide: boolean }) {
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given on approval'}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Reason">{d.adjustReason}</Info>
        <Info label="Quantity in / out">{formatNumber(d.totalIn)} / {formatNumber(d.totalOut)}</Info>
        {!hide && <Info label="Value moved">{formatINR(d.totalValue)}</Info>}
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
              <th className="px-3 py-2">Change</th><th className="px-3 py-2 text-right">Qty</th>{!hide && <><th className="px-3 py-2 text-right">Rate</th><th className="px-3 py-2 text-right">Value</th></>}
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2">{l.item.code}: {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                <td className="px-3 py-2">{l.godown.code}</td>
                <td className="px-3 py-2">{l.location ? `${l.location.code}${l.location.isRejected ? ' (rejected stock)' : ''}` : 'Whole godown'}</td>
                <td className="px-3 py-2"><StockTypeBadge type={l.stockType} /></td>
                <td className="px-3 py-2"><Badge tone={l.direction > 0 ? 'success' : 'warning'}>{l.direction > 0 ? 'Increase' : 'Decrease'}</Badge></td>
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
