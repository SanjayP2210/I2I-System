import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accDocActionRefusal, ALLOCATION_STATUSES, RECEIPT_MODES, ReceiptMode } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, LedgerMapping, OpenBill, OpenItemsForParty, Receipt } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import {
  AllocationDraft, allocationLines, allocationProblem, allocationSplit, amountOf, draftFromReceipt, emptyReceiptForm, formFromReceipt, oldestFirstDraft, receiptBody, ReceiptForm,
  receiptProblem,
} from './accountsForm';
import { AccActions, AccStatusBadge, PostingsTable } from './accountsUi';

const PATH = '/accounts/receipts';
const BANK_FIELD = 'bank_details';
type OrderRef = { id: string; docNo: string; isActive?: boolean };

/** A party's open bills in the branch (what each still owes), for the allocation table. */
const useOpenBills = (partyId: string) => useQuery({
  queryKey: ['receipt-open-items', partyId],
  queryFn: () => api<OpenItemsForParty>(`${PATH}/open-items?partyId=${partyId}`),
  enabled: !!partyId,
});

/**
 * /accounts/receipts/new and /accounts/receipts/:id: the form while a draft or rejected, otherwise the record with its
 * actions. The party's open bills are listed with an Allocate amount each, filled oldest first whenever the party or
 * amount changes; what is not allocated stays on the party as an advance. Approval posts it (Dr bank or cash, Cr the
 * party) and settles the bills; a posted receipt's advance can be allocated later.
 */
export default function ReceiptPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['receipt', id], queryFn: () => api<Receipt>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.receipt.create') : !!d && can(user, 'acc.receipt.edit') && !accDocActionRefusal('Receipt', d.status, 'edit');
  const bankHidden = d ? !d.bankDetails : isHidden(user, BANK_FIELD);
  const [params] = useSearchParams();
  /** ?partyId=&orderId= (from Invoice Clearance or an order) start a new receipt for that party and order. */
  const [form, setForm] = useState<ReceiptForm>(() => ({ ...emptyReceiptForm(), partyId: params.get('partyId') ?? '', orderId: params.get('orderId') ?? '' }));
  const [draft, setDraft] = useState<AllocationDraft>({});
  /** Bumped when the party or amount changes: the allocation is refilled oldest first once the bills are in. */
  const [refill, setRefill] = useState(0);
  useEffect(() => { if (d) { setForm(formFromReceipt(d)); setDraft(draftFromReceipt(d)); } }, [d]);
  const set = <K extends keyof ReceiptForm>(k: K, v: ReceiptForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const open = useOpenBills(editable ? form.partyId : '');
  const bills: OpenBill[] = open.data?.items ?? [];
  useEffect(() => { if (refill && open.data) setDraft(oldestFirstDraft(amountOf(form.amount), open.data.items)); }, [refill, open.data]); // the amount is read when refill bumps
  const mapping = useQuery({ queryKey: ['ledger-mapping'], queryFn: () => api<LedgerMapping>('/accounts/ledger-mapping'), enabled: editable && can(user, 'acc.ledger_mapping.view') });
  const choices: AccRef[] = [...(mapping.data?.bankLedgers ?? []), ...(mapping.data?.cashLedgers ?? [])];
  if (d && !choices.some((l) => l.id === d.ledgerId)) choices.unshift(d.ledger);

  const done = async (r: Receipt) => {
    qc.setQueryData(['receipt', r.id], r);
    await qc.invalidateQueries({ queryKey: ['receipt'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['receipt-open-items'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = receiptProblem(form, draft, bills);
  const save = useMutation({
    mutationFn: () => api<Receipt>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: receiptBody(form, draft, { rowVersion: d?.rowVersion, bankHidden }) }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const amount = amountOf(form.amount);
  const split = allocationSplit(amount, draft);

  return (
    <>
      <PageHeader title={isNew ? 'New receipt' : d!.docNo ? `Receipt ${d!.docNo}` : 'Receipt (not posted yet)'}
        description={d ? `${d.party.name} · ${formatINR(d.amount)}` : 'Money received from a customer, into a bank or cash ledger'}
        actions={d && <><AccStatusBadge status={d.status} /><PrintButton doc="receipts" id={d.id} /></>} />
      {d && <AccActions<Receipt> path={PATH} resource="acc.receipt" label="Receipt" d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            <Field label="Party (customer)" htmlFor="partyId">
              <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ usable: 'true', customer: 'true' }} searchable value={form.partyId}
                label={(p) => `${p.code} · ${p.name}`} current={d?.party ?? null}
                onChange={(v) => { setForm((f) => ({ ...f, partyId: v ?? '', orderId: '' })); setDraft({}); setRefill((n) => n + 1); }} />
            </Field>
            <Field label="Bank or cash ledger" htmlFor="ledgerId" hint="The bank and cash ledgers set on the Ledger Mapping page">
              {mapping.data || !can(user, 'mst.ledger.view') ? (
                <Select id="ledgerId" value={form.ledgerId} onChange={(e) => set('ledgerId', e.target.value)}>
                  <option value="">—</option>
                  {choices.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
                </Select>
              ) : (
                <RefSelect<AccRef & { isActive?: boolean }> id="ledgerId" endpoint="/masters/ledgers" filter={{ usable: 'true' }} searchable value={form.ledgerId}
                  label={(l) => `${l.code} · ${l.name}`} current={d?.ledger ?? null} onChange={(v) => set('ledgerId', v ?? '')} />
              )}
            </Field>
            <Field label="Amount (₹)" htmlFor="amount">
              <Input id="amount" type="number" min={0} step="0.01" value={form.amount} onChange={(e) => { set('amount', e.target.value); setRefill((n) => n + 1); }} />
            </Field>
            <Field label="Mode" htmlFor="mode">
              <Select id="mode" value={form.mode} onChange={(e) => set('mode', e.target.value)}>
                <option value="">—</option>
                {(Object.keys(RECEIPT_MODES) as ReceiptMode[]).map((m) => <option key={m} value={m}>{RECEIPT_MODES[m]}</option>)}
              </Select>
            </Field>
            {can(user, 'ord.order.view') && (
              <Field label="Advance held for order" htmlFor="orderId" hint="Invoice Clearance counts the receipt for this order">
                <RefSelect<OrderRef> id="orderId" endpoint="/orders" filter={{ partyId: form.partyId }} allowEmpty emptyLabel="None" value={form.orderId}
                  label={(o) => o.docNo} current={d?.order ?? null} onChange={(v) => set('orderId', v ?? '')} />
              </Field>
            )}
            {!bankHidden && (
              <>
                <Field label="Instrument number" htmlFor="instrumentNo" hint="Cheque, UTR or reference"><Input id="instrumentNo" maxLength={60} value={form.instrumentNo} onChange={(e) => set('instrumentNo', e.target.value)} /></Field>
                <Field label="Instrument date" htmlFor="instrumentDate"><Input id="instrumentDate" type="date" value={form.instrumentDate} onChange={(e) => set('instrumentDate', e.target.value)} /></Field>
                <Field label="Bank name" htmlFor="bankName"><Input id="bankName" maxLength={120} value={form.bankName} onChange={(e) => set('bankName', e.target.value)} /></Field>
              </>
            )}
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          {form.partyId && (
            <AllocationTable bills={bills} loading={open.isLoading} draft={draft} onChange={setDraft} amount={amount}
              onOldestFirst={() => setDraft(oldestFirstDraft(amount, bills))} partyAdvance={open.data?.partyAdvance} />
          )}
          {form.partyId && (
            <p className="text-sm" role="status" aria-label="Allocation">Allocated <strong>{formatINR(split.allocated)}</strong> · Remaining as advance <strong>{formatINR(split.remaining)}</strong></p>
          )}
          {d?.reason && <Alert tone="info">{d.status === 'RJ' ? 'Rejected' : 'Note'}: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Returned d={d} />}
      {d && <Record d={d} onDone={done} />}
    </>
  );
}

/** A posted receipt that came through a bank: its cheque return, or the link to make one. */
function Returned({ d }: { d: Receipt }) {
  const { user } = useAuth();
  const back = d.chequeReturns?.[0];
  if (back) {
    return (
      <Alert tone="info">
        {back.status === 'AU' ? `Returned by the bank on ${formatDate(back.docDate)}: its bills are open again.` : 'A cheque return of this receipt waits to be posted.'}{' '}
        {can(user, 'acc.cheque_return.view') && <Link className="underline" to={`/accounts/cheque-returns/${back.id}`}>{back.docNo ?? 'Open the cheque return'}</Link>}
      </Alert>
    );
  }
  if (d.status !== 'AU' || d.mode === 'CASH' || !can(user, 'acc.cheque_return.create')) return null;
  return <p className="my-3 text-sm">Did the bank send it back? <Link className="text-primary underline" to={`/accounts/cheque-returns/new?receiptId=${d.id}`}>Enter a cheque return</Link>. Work in the year the bank returned it.</p>;
}

/** The party's open bills with an editable Allocate amount each. */
function AllocationTable({ bills, loading, draft, onChange, amount, onOldestFirst, partyAdvance }: {
  bills: OpenBill[]; loading: boolean; draft: AllocationDraft; onChange: (d: AllocationDraft) => void; amount: number; onOldestFirst: () => void; partyAdvance?: string;
}) {
  return (
    <Card className="overflow-x-auto p-0">
      <div className="flex flex-wrap items-center gap-3 px-3 pt-3">
        <h2 className="text-sm font-semibold">Open bills of the party</h2>
        <Button type="button" size="sm" variant="secondary" disabled={!bills.length || !(amount > 0)} onClick={onOldestFirst}>Oldest first</Button>
        {!!Number(partyAdvance) && <span className="text-xs text-muted-foreground">Advance already held for this party: {formatINR(partyAdvance)}</span>}
      </div>
      {loading ? <Loading /> : !bills.length ? <p className="px-3 py-3 text-sm text-muted-foreground">No open bills: the whole amount stays as an advance.</p> : (
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Bill</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Due</th><th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2 text-right">Settled</th><th className="px-3 py-2 text-right">Outstanding</th><th className="px-3 py-2 text-right">Allocate</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id} className="border-t border-border">
                <td className="px-3 py-2 font-mono text-xs">{b.docNo ?? '—'}</td>
                <td className="px-3 py-2">{formatDate(b.docDate)}</td>
                <td className="px-3 py-2">{formatDate(b.dueDate)}</td>
                <td className="px-3 py-2 text-right">{formatINR(b.amount)}</td>
                <td className="px-3 py-2 text-right">{formatINR(b.settledAmount)}</td>
                <td className="px-3 py-2 text-right">{formatINR(b.outstanding)}</td>
                <td className="px-3 py-2 text-right">
                  <Input aria-label={`Allocate to ${b.docNo ?? 'bill'}`} className="ml-auto w-32 text-right" type="number" min={0} step="0.01"
                    value={draft[b.id] ?? ''} onChange={(e) => onChange({ ...draft, [b.id]: e.target.value })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function Record({ d, onDone }: { d: Receipt; onDone: (r: Receipt) => void }) {
  const { user } = useAuth();
  const advance = amountOf(d.advance);
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given when posted'}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Party">{d.party.code}: {d.party.name}</Info>
        <Info label="Bank or cash">{d.ledger.code}: {d.ledger.name}</Info>
        <Info label="Amount">{formatINR(d.amount)}</Info>
        <Info label="Allocated">{formatINR(d.allocatedAmount)}</Info>
        <Info label="Advance">{formatINR(d.advance)}</Info>
        <Info label="Mode">{d.mode ? RECEIPT_MODES[d.mode as ReceiptMode] ?? d.mode : '—'}</Info>
        <Info label="Advance held for order">{d.order ? <Link className="underline" to={`/orders/${d.order.id}`}>{d.order.docNo}</Link> : '—'}</Info>
        {d.bankDetails && (
          <>
            <Info label="Instrument number">{d.bankDetails.instrumentNo ?? '—'}</Info>
            <Info label="Instrument date">{d.bankDetails.instrumentDate ? formatDate(d.bankDetails.instrumentDate) : '—'}</Info>
            <Info label="Bank name">{d.bankDetails.bankName ?? '—'}</Info>
          </>
        )}
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Approved by">{d.authByName ?? '—'}</Info>
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      {!!d.allocations.length && (
        <Card className="overflow-x-auto p-0">
          <h2 className="px-3 pt-3 text-sm font-semibold">Allocations</h2>
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Bill</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Due</th><th className="px-3 py-2 text-right">Bill amount</th>
                <th className="px-3 py-2 text-right">Settled so far</th><th className="px-3 py-2 text-right">Allocated</th><th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {d.allocations.map((a) => (
                <tr key={a.id} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-xs">{a.openItem.docNo ?? '—'}</td>
                  <td className="px-3 py-2">{formatDate(a.openItem.docDate)}</td>
                  <td className="px-3 py-2">{formatDate(a.openItem.dueDate)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(a.openItem.amount)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(a.openItem.settledAmount)}</td>
                  <td className="px-3 py-2 text-right">{formatINR(a.amount)}</td>
                  <td className="px-3 py-2">{ALLOCATION_STATUSES[a.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {d.status === 'AU' && advance > 0 && can(user, 'acc.receipt.edit') && <AllocateAdvance d={d} advance={advance} onDone={onDone} />}
      <PostingsTable postings={d.postings} />
    </div>
  );
}

/** A posted receipt's advance set against the party's open bills (oldest first, or as typed). */
function AllocateAdvance({ d, advance, onDone }: { d: Receipt; advance: number; onDone: (r: Receipt) => void }) {
  const open = useOpenBills(d.partyId);
  const bills = open.data?.items ?? [];
  const [draft, setDraft] = useState<AllocationDraft>({});
  useEffect(() => { if (open.data) setDraft(oldestFirstDraft(advance, open.data.items)); }, [open.data, advance]);
  const problem = bills.length ? allocationProblem(advance, draft, bills) : null;
  const lines = allocationLines(draft);
  const allocate = useMutation({
    mutationFn: () => api<Receipt>(`${PATH}/${d.id}/allocate`, { method: 'POST', json: { rowVersion: d.rowVersion, allocations: lines } }),
    onSuccess: onDone,
  });
  const split = allocationSplit(advance, draft);
  return (
    <section aria-label="Allocate advance" className="space-y-2">
      <h2 className="text-sm font-semibold">Allocate advance ({formatINR(advance)})</h2>
      <AllocationTable bills={bills} loading={open.isLoading} draft={draft} onChange={setDraft} amount={advance} onOldestFirst={() => setDraft(oldestFirstDraft(advance, bills))} />
      <p className="text-sm">Allocating <strong>{formatINR(split.allocated)}</strong> · Still an advance <strong>{formatINR(split.remaining)}</strong></p>
      {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
      <SaveError error={allocate.error} />
      <Button size="sm" disabled={allocate.isPending || !!problem || !lines.length} onClick={() => allocate.mutate()}>{allocate.isPending ? 'Allocating…' : 'Allocate advance'}</Button>
    </section>
  );
}
