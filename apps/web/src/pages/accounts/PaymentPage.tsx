import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accDocActionRefusal, ALLOCATION_STATUSES, RECEIPT_MODES, ReceiptMode } from '@erp/shared';
import { api, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, LedgerMapping, OpenBill, PayableOpenBill, PayableOpenItems, Payment } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { AllocationDraft, allocationLines, allocationProblem, allocationSplit, amountOf, oldestFirstDraft } from './accountsForm';
import { AccActions, AccStatusBadge, PostingsTable } from './accountsUi';
import { draftFromPayment, emptyPaymentForm, formFromPayment, paymentBody, PaymentForm, paymentNet, paymentProblem } from './payablesForm';
import { GridCard, Td } from './payablesUi';

const PATH = '/accounts/payments';
const PAGE = '/accounts/vendor-payments';
const BANK_FIELD = 'bank_details';
type TdsPick = AccRef & { ratePct: string };

/** The allocation helpers take receivable-shaped bills: a payable bill is one with no order. */
const asOpenBills = (items: readonly PayableOpenBill[]): OpenBill[] => items.map((b) => ({ ...b, orderId: null }));

/** A vendor's open bills in the branch (what each still owes), for the allocation table. */
const useOpenBills = (partyId: string) => useQuery({
  queryKey: ['payment-open-items', partyId],
  queryFn: () => api<PayableOpenItems>(`${PATH}/open-items${qs({ partyId })}`),
  enabled: !!partyId,
});

/**
 * /accounts/vendor-payments/new and /accounts/vendor-payments/:id: the form while a draft or rejected, otherwise the
 * record with its actions. Copied from the receipt: the vendor's open bills with an Allocate amount each, filled
 * oldest first whenever the vendor or amount changes; what is not allocated stays as an advance. TDS on the payment
 * (an advance usually) leaves the bank paying the amount less TDS. Approval posts it (Dr vendor, Cr bank and TDS).
 */
export default function PaymentPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['payment', id], queryFn: () => api<Payment>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.payment.create') : !!d && can(user, 'acc.payment.edit') && !accDocActionRefusal('Payment', d.status, 'edit');
  const bankHidden = d ? !d.bankDetails : isHidden(user, BANK_FIELD);
  const [form, setForm] = useState<PaymentForm>(emptyPaymentForm());
  const [draft, setDraft] = useState<AllocationDraft>({});
  const [refill, setRefill] = useState(0);
  useEffect(() => { if (d) { setForm(formFromPayment(d)); setDraft(draftFromPayment(d)); } }, [d]);
  const set = <K extends keyof PaymentForm>(k: K, v: PaymentForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const open = useOpenBills(editable ? form.partyId : '');
  const bills = asOpenBills(open.data?.items ?? []);
  useEffect(() => { if (refill && open.data) setDraft(oldestFirstDraft(amountOf(form.amount), asOpenBills(open.data.items))); }, [refill, open.data]); // the amount is read when refill bumps
  const mapping = useQuery({ queryKey: ['ledger-mapping'], queryFn: () => api<LedgerMapping>('/accounts/ledger-mapping'), enabled: editable && can(user, 'acc.ledger_mapping.view') });
  const choices: AccRef[] = [...(mapping.data?.bankLedgers ?? []), ...(mapping.data?.cashLedgers ?? [])];
  if (d && !choices.some((l) => l.id === d.ledgerId)) choices.unshift(d.ledger);
  const tdsVisible = can(user, 'acc.tds_section.view');
  const sections = useQuery({
    queryKey: ['/accounts/tds-sections', 'on', form.docDate],
    queryFn: () => api<{ items: TdsPick[] }>(`/accounts/tds-sections${qs({ on: form.docDate, pageSize: 100 })}`),
    enabled: editable && tdsVisible && !!form.docDate,
  });
  const tdsRate = amountOf(sections.data?.items.find((s) => s.id === form.tdsSectionId)?.ratePct);

  const done = async (r: Payment) => {
    qc.setQueryData(['payment', r.id], r);
    await qc.invalidateQueries({ queryKey: ['payment'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['payment-open-items'] });
    if (isNew) navigate(`${PAGE}/${r.id}`, { replace: true });
  };
  const problem = paymentProblem(form, draft, bills);
  const save = useMutation({
    mutationFn: () => api<Payment>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: paymentBody(form, draft, { rowVersion: d?.rowVersion, bankHidden }) }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const amount = amountOf(form.amount);
  const split = allocationSplit(amount, draft);
  const net = paymentNet(amount, tdsRate);

  return (
    <>
      <PageHeader title={isNew ? 'New vendor payment' : d!.docNo ? `Payment ${d!.docNo}` : 'Payment (not posted yet)'}
        description={d ? `${d.party.name} · ${formatINR(d.amount)}` : 'Money paid to a vendor, from a bank or cash ledger'}
        actions={d && <><AccStatusBadge status={d.status} /><PrintButton doc="payments" id={d.id} /></>} />
      {d && <AccActions<Payment> path={PATH} resource="acc.payment" label="Payment" d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            <Field label="Vendor" htmlFor="partyId">
              <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ usable: 'true', vendor: 'true' }} searchable value={form.partyId}
                label={(p) => `${p.code} · ${p.name}`} current={d?.party ?? null}
                onChange={(v) => { set('partyId', v ?? ''); setDraft({}); setRefill((n) => n + 1); }} />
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
            <Field label="Amount (₹)" htmlFor="amount" hint="Settled on the vendor's account; with TDS the bank pays the amount less TDS">
              <Input id="amount" type="number" min={0} step="0.01" value={form.amount} onChange={(e) => { set('amount', e.target.value); setRefill((n) => n + 1); }} />
            </Field>
            {tdsVisible && (
              <Field label="TDS section (optional)" htmlFor="tdsSectionId" hint="Sections in force on the date; usually on an advance">
                <Select id="tdsSectionId" value={form.tdsSectionId} onChange={(e) => set('tdsSectionId', e.target.value)}>
                  <option value="">No TDS</option>
                  {d?.tdsSection && !sections.data?.items.some((s) => s.id === d.tdsSection!.id) && <option value={d.tdsSection.id}>{d.tdsSection.code}</option>}
                  {(sections.data?.items ?? []).map((s) => <option key={s.id} value={s.id}>{s.code}: {s.name} ({Number(s.ratePct)}%)</option>)}
                </Select>
              </Field>
            )}
            <Field label="Mode" htmlFor="mode">
              <Select id="mode" value={form.mode} onChange={(e) => set('mode', e.target.value)}>
                <option value="">—</option>
                {(Object.keys(RECEIPT_MODES) as ReceiptMode[]).map((m) => <option key={m} value={m}>{RECEIPT_MODES[m]}</option>)}
              </Select>
            </Field>
            {!bankHidden && (
              <>
                <Field label="Instrument number" htmlFor="instrumentNo" hint="Cheque, UTR or reference"><Input id="instrumentNo" maxLength={60} value={form.instrumentNo} onChange={(e) => set('instrumentNo', e.target.value)} /></Field>
                <Field label="Instrument date" htmlFor="instrumentDate"><Input id="instrumentDate" type="date" value={form.instrumentDate} onChange={(e) => set('instrumentDate', e.target.value)} /></Field>
                <Field label="Bank name" htmlFor="bankName"><Input id="bankName" maxLength={120} value={form.bankName} onChange={(e) => set('bankName', e.target.value)} /></Field>
                <Field label="Print name" htmlFor="printName" hint="The payee name printed on a cheque"><Input id="printName" maxLength={200} value={form.printName} onChange={(e) => set('printName', e.target.value)} /></Field>
              </>
            )}
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          {tdsRate > 0 && amount > 0 && (
            <p className="text-sm" role="status" aria-label="TDS">TDS {tdsRate}% <strong>{formatINR(net.tds)}</strong> · Paid from bank <strong>{formatINR(net.net)}</strong></p>
          )}
          {form.partyId && (
            <AllocationTable bills={open.data?.items ?? []} loading={open.isLoading} draft={draft} onChange={setDraft} amount={amount}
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
            <Link to={PAGE}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Record d={d} onDone={done} />}
    </>
  );
}

/** The vendor's open bills with an editable Allocate amount each. */
function AllocationTable({ bills, loading, draft, onChange, amount, onOldestFirst, partyAdvance }: {
  bills: PayableOpenBill[]; loading: boolean; draft: AllocationDraft; onChange: (d: AllocationDraft) => void; amount: number; onOldestFirst: () => void; partyAdvance?: string;
}) {
  return (
    <Card className="overflow-x-auto p-0">
      <div className="flex flex-wrap items-center gap-3 px-3 pt-3">
        <h2 className="text-sm font-semibold">Open bills of the vendor</h2>
        <Button type="button" size="sm" variant="secondary" disabled={!bills.length || !(amount > 0)} onClick={onOldestFirst}>Oldest first</Button>
        {!!Number(partyAdvance) && <span className="text-xs text-muted-foreground">Advance already paid to this vendor: {formatINR(partyAdvance)}</span>}
      </div>
      {loading ? <Loading /> : !bills.length ? <p className="px-3 py-3 text-sm text-muted-foreground">No open bills: the whole amount stays as an advance.</p> : (
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Bill</th><th className="px-3 py-2">Vendor bill no</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Due</th>
              <th className="px-3 py-2 text-right">Amount</th><th className="px-3 py-2 text-right">Settled</th><th className="px-3 py-2 text-right">Outstanding</th><th className="px-3 py-2 text-right">Allocate</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id} className="border-t border-border">
                <td className="px-3 py-2 font-mono text-xs">{b.docNo ?? '—'}</td>
                <td className="px-3 py-2 font-mono text-xs">{b.billNo ?? '—'}</td>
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

const DOC_PATH: Record<string, string> = { 'acc.vendor_bill': '/accounts/vendor-bills', 'acc.opening_balance': '/accounts/opening-balances' };

function Record({ d, onDone }: { d: Payment; onDone: (r: Payment) => void }) {
  const { user } = useAuth();
  const advance = amountOf(d.advance);
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given when posted'}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Vendor">{d.party.code}: {d.party.name}</Info>
        <Info label="Bank or cash">{d.ledger.code}: {d.ledger.name}</Info>
        <Info label="Amount">{formatINR(d.amount)}</Info>
        <Info label="TDS">{Number(d.tdsAmount) ? `${formatINR(d.tdsAmount)}${d.tdsSection ? ` (${d.tdsSection.code}, ${amountOf(d.tdsRatePct)}%)` : ''}` : 'None'}</Info>
        <Info label="Paid from bank">{formatINR(d.netAmount)}</Info>
        <Info label="Allocated">{formatINR(d.allocatedAmount)}</Info>
        <Info label="Advance">{formatINR(d.advance)}</Info>
        <Info label="Mode">{d.mode ? RECEIPT_MODES[d.mode as ReceiptMode] ?? d.mode : '—'}</Info>
        {d.bankDetails && (
          <>
            <Info label="Instrument number">{d.bankDetails.instrumentNo ?? '—'}</Info>
            <Info label="Instrument date">{d.bankDetails.instrumentDate ? formatDate(d.bankDetails.instrumentDate) : '—'}</Info>
            <Info label="Bank name">{d.bankDetails.bankName ?? '—'}</Info>
            <Info label="Print name">{d.bankDetails.printName ?? '—'}</Info>
          </>
        )}
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Approved by">{d.authByName ?? '—'}</Info>
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      {!!d.allocations.length && (
        <GridCard title="Allocations" head={['Bill', 'Date', 'Due', 'Bill amount', 'Settled so far', 'Allocated', 'Status']}>
          {d.allocations.map((a) => (
            <tr key={a.id} className="border-t border-border">
              <Td mono>{DOC_PATH[a.openItem.docType] ? <Link className="underline" to={`${DOC_PATH[a.openItem.docType]}/${a.openItem.docId}`}>{a.openItem.docNo ?? '—'}</Link> : a.openItem.docNo ?? '—'}</Td>
              <Td>{formatDate(a.openItem.docDate)}</Td>
              <Td>{formatDate(a.openItem.dueDate)}</Td>
              <Td right>{formatINR(a.openItem.amount)}</Td>
              <Td right>{formatINR(a.openItem.settledAmount)}</Td>
              <Td right>{formatINR(a.amount)}</Td>
              <Td>{ALLOCATION_STATUSES[a.status]}</Td>
            </tr>
          ))}
        </GridCard>
      )}
      {d.status === 'AU' && advance > 0 && can(user, 'acc.payment.edit') && <AllocateAdvance d={d} advance={advance} onDone={onDone} />}
      <PostingsTable postings={d.postings} />
    </div>
  );
}

/** A posted payment's advance set against the vendor's open bills (oldest first, or as typed). */
function AllocateAdvance({ d, advance, onDone }: { d: Payment; advance: number; onDone: (r: Payment) => void }) {
  const open = useOpenBills(d.partyId);
  const raw = open.data?.items ?? [];
  const bills = asOpenBills(raw);
  const [draft, setDraft] = useState<AllocationDraft>({});
  useEffect(() => { if (open.data) setDraft(oldestFirstDraft(advance, asOpenBills(open.data.items))); }, [open.data, advance]);
  const problem = bills.length ? allocationProblem(advance, draft, bills) : null;
  const lines = allocationLines(draft);
  const allocate = useMutation({
    mutationFn: () => api<Payment>(`${PATH}/${d.id}/allocate`, { method: 'POST', json: { rowVersion: d.rowVersion, allocations: lines } }),
    onSuccess: onDone,
  });
  const split = allocationSplit(advance, draft);
  return (
    <section aria-label="Allocate advance" className="space-y-2">
      <h2 className="text-sm font-semibold">Allocate advance ({formatINR(advance)})</h2>
      <AllocationTable bills={raw} loading={open.isLoading} draft={draft} onChange={setDraft} amount={advance} onOldestFirst={() => setDraft(oldestFirstDraft(advance, bills))} />
      <p className="text-sm">Allocating <strong>{formatINR(split.allocated)}</strong> · Still an advance <strong>{formatINR(split.remaining)}</strong></p>
      {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
      <SaveError error={allocate.error} />
      <Button size="sm" disabled={allocate.isPending || !!problem || !lines.length} onClick={() => allocate.mutate()}>{allocate.isPending ? 'Allocating…' : 'Allocate advance'}</Button>
    </section>
  );
}
