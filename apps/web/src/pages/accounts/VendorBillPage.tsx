import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accDocActionRefusal, TAX_CATEGORIES, TAX_CATEGORY_CODES, VENDOR_BILL_KINDS } from '@erp/shared';
import { api, ApiError, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, BillableLine, VendorBill } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { amountOf } from './accountsForm';
import { AccActions, AccStatusBadge, PostingsTable } from './accountsUi';
import {
  BillFormLine, billLinesFromBillable, emptyExpenseLine, emptyVendorBillForm, ExpenseFormLine, expenseValue, formFromVendorBill, TDS_NONE, TDS_VENDOR, vendorBillBody, VendorBillForm,
  vendorBillProblem,
} from './payablesForm';
import { GridCard, MatchBadge, MatchLineBadge, Td } from './payablesUi';

const PATH = '/accounts/vendor-bills';
const RATE_FIELD = 'purchase_rate';
type PartyPick = AccRef & { isActive?: boolean };
type DocPick = { id: string; docNo: string | null; isActive?: boolean };
type HsnPick = { id: string; code: string; description?: string | null; isActive?: boolean };

/** The error's code when the server refused with one (DUPLICATE_BILL, MATCH_FAILED, ...). */
const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : null);

/**
 * /accounts/vendor-bills/new and /accounts/vendor-bills/:id: the form while a draft or rejected (vendor, optional PO or
 * GRN, the vendor's invoice number and date, TDS; Pull lines loads the GRN lines still to bill), otherwise the record:
 * the three-way match per line (QC accepted quantity, PO rate, tolerances from Settings), totals, TDS, the payable open
 * item and what settled it, and the postings. A mismatch stops submit and approval; only the override right passes it,
 * with a reason typed on the page.
 */
export default function VendorBillPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['vendor-bill', id], queryFn: () => api<VendorBill>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.vendor_bill.create') : !!d && can(user, 'acc.vendor_bill.edit') && !accDocActionRefusal('Vendor bill', d.status, 'edit');
  const ratesHidden = isHidden(user, RATE_FIELD);
  const [form, setForm] = useState<VendorBillForm>(emptyVendorBillForm());
  useEffect(() => { if (d) setForm(formFromVendorBill(d)); }, [d]);
  const set = <K extends keyof VendorBillForm>(k: K, v: VendorBillForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setLine = (i: number, patch: Partial<BillFormLine>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const setExpense = (i: number, patch: Partial<ExpenseFormLine>) => setForm((f) => ({ ...f, expenses: f.expenses.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));

  const pull = useMutation({
    mutationFn: () => api<{ items: BillableLine[] }>(`${PATH}/billable${qs({ vendorId: form.vendorId, poId: form.poId || undefined, grnId: form.grnId || undefined })}`),
    onSuccess: (r) => setForm((f) => ({ ...f, lines: billLinesFromBillable(r.items, f.lines, ratesHidden) })),
  });
  const tdsOn = form.billDate || form.docDate;
  const tdsVisible = can(user, 'acc.tds_section.view');

  const done = async (r: VendorBill) => {
    qc.setQueryData(['vendor-bill', r.id], r);
    await qc.invalidateQueries({ queryKey: ['vendor-bill'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = vendorBillProblem(form, ratesHidden);
  const save = useMutation({
    mutationFn: () => api<VendorBill>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: vendorBillBody(form, { rowVersion: d?.rowVersion, ratesHidden }) }),
    onSuccess: done,
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const duplicate = codeOf(save.error) === 'DUPLICATE_BILL' ? errorText(save.error) : undefined;

  return (
    <>
      <PageHeader title={isNew ? 'New vendor bill' : d!.docNo ? `Vendor bill ${d!.docNo}` : 'Vendor bill (not posted yet)'}
        description={d ? `${d.vendor.name} · invoice ${d.billNo} · ${formatINR(d.billTotal)} · ${VENDOR_BILL_KINDS[d.kind] ?? d.kind}` : "A vendor's invoice, booked against the GRN lines it charges for, or against expense heads (freight, repairs, rent, power, services)"}
        actions={d && <><div className="flex gap-2"><MatchBadge status={d.matchStatus} /><AccStatusBadge status={d.status} /></div><PrintButton doc="vendor-bills" id={d.id} /></>} />
      {d?.matchStatus === 'MISMATCH' && ['DR', 'RJ', 'SB'].includes(d.status) && (
        <div className="mb-4"><Alert>Three-way match failed: the bill charges for more than QC accepted, or above the PO rate (see the lines below). Submit and approval stop until the bill is corrected or an Admin overrides the match with a reason.</Alert></div>
      )}
      {d && <AccActions<VendorBill> path={PATH} resource="acc.vendor_bill" label="Vendor bill" d={d} onDone={done} />}
      {d && <OverrideMatch d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set('docDate', e.target.value)} /></Field>
            <Field label="Vendor" htmlFor="vendorId">
              <RefSelect<PartyPick> id="vendorId" endpoint="/masters/parties" filter={{ usable: 'true', vendor: 'true' }} searchable value={form.vendorId}
                label={(p) => `${p.code} · ${p.name}`} current={d?.vendor ?? null}
                onChange={(v) => setForm((f) => ({ ...f, vendorId: v ?? '', poId: '', grnId: '', lines: [] }))} />
            </Field>
            <Field label="Purchase order (optional)" htmlFor="poId" hint="Pull lines takes only this PO's GRN lines">
              <RefSelect<DocPick> id="poId" endpoint="/purchase/orders" filter={{ vendorId: form.vendorId }} allowEmpty emptyLabel="Any" value={form.poId}
                label={(o) => o.docNo ?? '(no number)'} current={d?.po ?? null} onChange={(v) => set('poId', v ?? '')} />
            </Field>
            <Field label="GRN (optional)" htmlFor="grnId" hint="Pull lines takes only this GRN's lines">
              <RefSelect<DocPick> id="grnId" endpoint="/stores/grn" filter={{ vendorId: form.vendorId, status: 'AU' }} allowEmpty emptyLabel="Any" value={form.grnId}
                label={(o) => o.docNo ?? '(no number)'} current={d?.grn ?? null} onChange={(v) => set('grnId', v ?? '')} />
            </Field>
            <Field label="Vendor invoice number" htmlFor="billNo" error={duplicate}>
              <Input id="billNo" maxLength={40} value={form.billNo} onChange={(e) => set('billNo', e.target.value)} />
            </Field>
            <Field label="Vendor invoice date" htmlFor="billDate"><Input id="billDate" type="date" value={form.billDate} onChange={(e) => set('billDate', e.target.value)} /></Field>
            <Field label="Due date (optional)" htmlFor="dueDate" hint="Blank: the bill date plus the PO's payment term days, else the vendor's">
              <Input id="dueDate" type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />
            </Field>
            <Field label="Round off (₹, optional)" htmlFor="roundOff" hint="The vendor's rounding, less than one rupee either way">
              <Input id="roundOff" type="number" min={-0.99} max={0.99} step="0.01" value={form.roundOff} onChange={(e) => set('roundOff', e.target.value)} />
            </Field>
            {tdsVisible ? (
              <Field label="TDS section" htmlFor="tdsChoice" hint="Sections in force on the invoice date">
                <TdsChoice id="tdsChoice" on={tdsOn} value={form.tdsChoice} current={d?.tdsSection ?? null} onChange={(v) => set('tdsChoice', v)} />
              </Field>
            ) : (
              <Info label="TDS section">{form.tdsChoice === TDS_VENDOR ? "The vendor's own" : form.tdsChoice === TDS_NONE ? 'None' : d?.tdsSection?.code ?? '—'}</Info>
            )}
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></Field>
          </Card>
          <Card className="space-y-3 overflow-x-auto">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-semibold">Lines</h2>
              <Button type="button" size="sm" variant="secondary" disabled={!form.vendorId || pull.isPending} onClick={() => pull.mutate()}>{pull.isPending ? 'Pulling…' : 'Pull lines'}</Button>
              <span className="text-xs text-muted-foreground">The vendor's authorised GRN lines still to bill (QC accepted less billed), of the PO or GRN when chosen.</span>
            </div>
            <SaveError error={pull.error} />
            {pull.isSuccess && !form.lines.length && <p className="text-sm text-muted-foreground">Nothing left to bill for this vendor{form.poId || form.grnId ? ' on the PO or GRN chosen' : ''}.</p>}
            {!!form.lines.length && (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1">GRN</th><th className="px-2 py-1">PO</th><th className="px-2 py-1">Item</th><th className="px-2 py-1 text-right">Accepted</th>
                    <th className="px-2 py-1 text-right">Billed before</th><th className="px-2 py-1 text-right">To bill</th>
                    {!ratesHidden && <th className="px-2 py-1 text-right">PO rate</th>}
                    <th className="px-2 py-1">Quantity</th>{!ratesHidden && <th className="px-2 py-1">Rate (₹)</th>}<th className="px-2 py-1">Disc %</th><th className="px-2 py-1">Remarks</th><th />
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((l, i) => (
                    <tr key={l.grnLineId} className="border-t border-border align-top">
                      <Td mono>{l.grnNo || '—'}</Td>
                      <Td mono>{l.poNo || '—'}</Td>
                      <Td>{l.itemCode} <span className="text-xs text-muted-foreground">{l.itemName} · {l.uom}</span></Td>
                      <Td right>{l.acceptedQty}</Td>
                      <Td right>{l.billedQty}</Td>
                      <Td right>{l.toBill}</Td>
                      {!ratesHidden && <Td right>{l.refRate ? formatINR(l.refRate) : '—'}</Td>}
                      <td className="px-2 py-1"><Input aria-label={`Quantity, line ${i + 1}`} className="w-24 text-right" type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} /></td>
                      {!ratesHidden && (
                        <td className="px-2 py-1"><Input aria-label={`Rate, line ${i + 1}`} className="w-28 text-right" type="number" min={0} step="0.0001" value={l.rate} placeholder="PO rate" onChange={(e) => setLine(i, { rate: e.target.value })} /></td>
                      )}
                      <td className="px-2 py-1"><Input aria-label={`Discount, line ${i + 1}`} className="w-20 text-right" type="number" min={0} max={100} step="0.01" value={l.discPct} onChange={(e) => setLine(i, { discPct: e.target.value })} /></td>
                      <td className="px-2 py-1"><Input aria-label={`Remarks, line ${i + 1}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></td>
                      <td className="px-2 py-1"><Button type="button" size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((_, j) => j !== i) }))}>Remove</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {!!form.lines.length && <p className="text-xs text-muted-foreground">Tax, totals, TDS and the three-way match are worked out when the bill is saved.</p>}
          </Card>
          <ExpenseLines lines={form.expenses} ratesHidden={ratesHidden} current={d}
            onAdd={() => setForm((f) => ({ ...f, expenses: [...f.expenses, emptyExpenseLine()] }))}
            onChange={setExpense} onRemove={(i) => setForm((f) => ({ ...f, expenses: f.expenses.filter((_, j) => j !== i) }))} />
          {d?.reason && <Alert tone="info">{d.status === 'RJ' ? 'Rejected' : 'Note'}: {d.reason}</Alert>}
          {problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
          {duplicate ? <Alert>{duplicate}</Alert> : <SaveError error={save.error} />}
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      )}
      {d && <Record d={d} ratesHidden={ratesHidden} />}
    </>
  );
}

/** The bill's TDS: the vendor's own section, none, or a section in force on the invoice date. */
function TdsChoice({ id, on, value, current, onChange }: { id: string; on: string; value: string; current: AccRef | null; onChange: (v: string) => void }) {
  const list = useQuery({
    queryKey: ['/accounts/tds-sections', 'on', on],
    queryFn: () => api<{ items: (AccRef & { ratePct: string })[] }>(`/accounts/tds-sections${qs({ on, pageSize: 100 })}`),
    enabled: !!on,
  });
  const rows = list.data?.items ?? [];
  const known = current && !rows.some((r) => r.id === current.id) ? [{ ...current, ratePct: '' }, ...rows] : rows;
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value={TDS_VENDOR}>The vendor's own section</option>
      <option value={TDS_NONE}>No TDS</option>
      {known.map((s) => <option key={s.id} value={s.id}>{s.code}: {s.name}{s.ratePct !== '' ? ` (${Number(s.ratePct)}%)` : ''}</option>)}
    </Select>
  );
}

/** Admin only (acc.vendor_bill.override): passes a mismatch with a reason, kept in the override log. On the page, not a pop-up. */
function OverrideMatch({ d, onDone }: { d: VendorBill; onDone: (r: VendorBill) => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: () => api<VendorBill>(`${PATH}/${d.id}/override-match`, { method: 'POST', json: { rowVersion: d.rowVersion, reason: reason.trim() } }),
    onSuccess: (r) => { setOpen(false); setReason(''); onDone(r); },
  });
  if (!can(user, 'acc.vendor_bill.override') || d.matchStatus !== 'MISMATCH' || !['DR', 'RJ', 'SB'].includes(d.status)) return null;
  return (
    <Card className="mb-4 space-y-3">
      {!open ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Override the match</Button>
          <span className="text-xs text-muted-foreground">Passes the mismatch for this bill; the reason goes to the override log.</span>
        </div>
      ) : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(); }}>
          <Field label="Reason to override the three-way match" htmlFor="overrideReason" className="min-w-72 flex-1">
            <Input id="overrideReason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>Override</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

function Record({ d, ratesHidden }: { d: VendorBill; ratesHidden: boolean }) {
  const rate = (v: string | number | null | undefined) => (v === null || v === undefined ? '—' : formatINR(v));
  const grn = d.lines.filter((l) => l.kind !== 'EXPENSE');
  const expense = d.lines.filter((l) => l.kind === 'EXPENSE');
  return (
    <div className="mt-4 max-w-6xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Number">{d.docNo ?? 'Given when posted'}</Info>
        <Info label="Date">{formatDate(d.docDate)}</Info>
        <Info label="Vendor">{d.vendor.code}: {d.vendor.name}</Info>
        <Info label="Vendor invoice">{d.billNo}, {formatDate(d.billDate)}</Info>
        <Info label="Kind">{VENDOR_BILL_KINDS[d.kind] ?? d.kind}</Info>
        <Info label="Due">{formatDate(d.dueDate)}</Info>
        <Info label="Purchase order">{d.po ? <Link className="underline" to={`/purchase/orders/${d.po.id}`}>{d.po.docNo}</Link> : '—'}</Info>
        <Info label="GRN">{d.grn ? <Link className="underline" to={`/stores/grn/${d.grn.id}`}>{d.grn.docNo}</Link> : '—'}</Info>
        <Info label="Supply">{d.intraState ? 'Within the state (CGST and SGST)' : 'Between states (IGST)'}</Info>
        <Info label="Three-way match"><MatchBadge status={d.matchStatus} /></Info>
        {d.tolerance && <Info label="Tolerances">Quantity {d.tolerance.qtyPct}% · rate {d.tolerance.ratePct}%</Info>}
        {d.overrideReason && <Info label={`Overridden${d.overrideByName ? ` by ${d.overrideByName}` : ''}`}>{d.overrideReason}</Info>}
        <Info label="Submitted by">{d.enteredByName ?? '—'}</Info>
        <Info label="Approved by">{d.authByName ?? '—'}</Info>
        {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
      </Card>
      {grn.length > 0 && <section aria-label="Three-way match">
        <GridCard title="Three-way match by line" head={['#', 'GRN', 'PO', 'Item', 'Accepted', 'Billed elsewhere', 'Max qty', 'Qty', ...(ratesHidden ? [] : ['PO rate', 'Max rate', 'Net rate', 'Amount']), 'Match', 'Why']}>
          {grn.map((l) => (
            <tr key={l.id} className="border-t border-border align-top">
              <Td>{l.seq}</Td>
              <Td mono>{l.grnNo ?? '—'}</Td>
              <Td mono>{l.poNo ?? '—'}</Td>
              <Td>{l.item?.code} <span className="text-xs text-muted-foreground">{l.item?.name} · {l.uom?.code}</span></Td>
              <Td right>{amountOf(l.acceptedQty)}</Td>
              <Td right>{amountOf(l.billedElsewhere)}</Td>
              <Td right>{l.maxQty}</Td>
              <Td right>{amountOf(l.qty)}</Td>
              {!ratesHidden && (
                <>
                  <Td right>{rate(l.poRate)}</Td>
                  <Td right>{rate(l.maxRate)}</Td>
                  <Td right>{rate(l.netRate)}</Td>
                  <Td right>{rate(l.amount)}</Td>
                </>
              )}
              <Td><MatchLineBadge status={l.matchStatus} /></Td>
              <Td>{l.matchReasons.length ? <ul className="list-disc pl-4 text-xs">{l.matchReasons.map((r, i) => <li key={i}>{r}</li>)}</ul> : '—'}</Td>
            </tr>
          ))}
        </GridCard>
      </section>}
      {expense.length > 0 && (
        <section aria-label="Expense and service lines">
          <GridCard title="Expense and service lines" head={['#', 'Expense head', 'Description', 'SAC/HSN', 'Qty', ...(ratesHidden ? [] : ['Rate', 'Amount']), 'GST %', 'Tax']}>
            {expense.map((l) => (
              <tr key={l.id} className="border-t border-border align-top">
                <Td>{l.seq}</Td>
                <Td>{l.ledger ? `${l.ledger.code} · ${l.ledger.name}` : '—'}</Td>
                <Td>{l.description ?? ''}</Td>
                <Td mono>{l.hsn?.code ?? '—'}</Td>
                <Td right>{amountOf(l.qty)}</Td>
                {!ratesHidden && (
                  <>
                    <Td right>{rate(l.netRate)}</Td>
                    <Td right>{rate(l.amount)}</Td>
                  </>
                )}
                <Td right>{amountOf(l.gstRate)}</Td>
                <Td right>{l.cgstAmount !== undefined ? formatINR(amountOf(l.cgstAmount) + amountOf(l.sgstAmount) + amountOf(l.igstAmount)) : '—'}</Td>
              </tr>
            ))}
          </GridCard>
        </section>
      )}
      <Card className="grid gap-3 text-sm sm:grid-cols-4" >
        <h2 className="text-sm font-semibold sm:col-span-4">Totals</h2>
        <Info label="Basic">{formatINR(d.basic)}</Info>
        <Info label="Taxable">{formatINR(d.taxableTotal)}</Info>
        <Info label="Not taxable">{formatINR(d.nonTaxableTotal)}</Info>
        {d.intraState ? (
          <>
            <Info label="CGST">{formatINR(d.cgstTotal)}</Info>
            <Info label="SGST">{formatINR(d.sgstTotal)}</Info>
          </>
        ) : <Info label="IGST">{formatINR(d.igstTotal)}</Info>}
        <Info label="Round off">{formatINR(d.roundOff)}</Info>
        <Info label="Bill total"><strong>{formatINR(d.billTotal)}</strong></Info>
        <Info label="TDS section">{d.tdsSection ? `${d.tdsSection.code}: ${d.tdsSection.name} (${amountOf(d.tdsRatePct)}%)` : 'None'}</Info>
        <Info label={`TDS base (${d.tdsOnBasic ? 'basic' : 'bill total'})`}>{formatINR(d.tdsBase)}</Info>
        <Info label="TDS">{formatINR(d.tdsAmount)}</Info>
        <Info label="Net payable"><strong>{formatINR(d.netPayable)}</strong></Info>
      </Card>
      {d.openItem && (
        <section aria-label="Payable" className="space-y-2">
          <Card className="grid gap-3 text-sm sm:grid-cols-5">
            <Info label="Payable">{formatINR(d.openItem.amount)}</Info>
            <Info label="Settled">{formatINR(d.openItem.settledAmount)}</Info>
            <Info label="Outstanding"><strong>{formatINR(d.openItem.outstanding)}</strong></Info>
            <Info label="Due">{formatDate(d.openItem.dueDate)}</Info>
            <Info label="Status">{d.openItem.status}</Info>
          </Card>
          {!!d.openItem.settlements.length && (
            <GridCard title="Settled by" head={['Document', 'Number', 'Date', 'Amount']}>
              {d.openItem.settlements.map((s) => (
                <tr key={s.id} className="border-t border-border">
                  <Td>{s.kind === 'PAYMENT' ? 'Payment' : 'Note'}</Td>
                  <Td mono><Link className="underline" to={`${s.kind === 'PAYMENT' ? '/accounts/vendor-payments' : '/accounts/notes'}/${s.docId}`}>{s.docNo ?? '—'}</Link></Td>
                  <Td>{formatDate(s.docDate)}</Td>
                  <Td right>{formatINR(s.amount)}</Td>
                </tr>
              ))}
            </GridCard>
          )}
        </section>
      )}
      <PostingsTable postings={d.postings} />
    </div>
  );
}

/**
 * 4c-1: expense and service lines (freight, repairs, rent, power, services) on the bill: the expense head (an expense
 * ledger), what it is, the SAC code (its GST slab on the bill date) or a tax category other than Taxable, quantity,
 * rate and discount. No item and no GRN: stock items are billed only from their accepted GRN lines above.
 */
function ExpenseLines({ lines, ratesHidden, current, onAdd, onChange, onRemove }: {
  lines: ExpenseFormLine[]; ratesHidden: boolean; current: VendorBill | undefined;
  onAdd: () => void; onChange: (i: number, patch: Partial<ExpenseFormLine>) => void; onRemove: (i: number) => void;
}) {
  const saved = (i: number) => current?.lines.filter((l) => l.kind === 'EXPENSE')[i];
  const total = lines.reduce((s, l) => s + expenseValue(l), 0);
  return (
    <Card className="space-y-3 overflow-x-auto">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold">Expense and service lines</h2>
        <Button type="button" size="sm" variant="secondary" disabled={ratesHidden} onClick={onAdd}>Add expense line</Button>
        <span className="text-xs text-muted-foreground">Freight, repairs, rent, power or a service: booked to the expense ledger chosen, without a GRN.</span>
      </div>
      {ratesHidden && <p className="text-xs text-muted-foreground">Your role does not see purchase rates, so it cannot enter expense lines.</p>}
      {!!lines.length && (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-2 py-1">Expense ledger</th><th className="px-2 py-1">Description</th><th className="px-2 py-1">SAC/HSN</th><th className="px-2 py-1">Tax category</th>
              <th className="px-2 py-1">Quantity</th><th className="px-2 py-1">Rate (₹)</th><th className="px-2 py-1">Disc %</th><th className="px-2 py-1">Remarks</th><th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const was = saved(i);
              return (
                <tr key={i} className="border-t border-border align-top">
                  <td className="min-w-56 px-2 py-1">
                    <RefSelect<AccRef & { isActive?: boolean }> id={`expense-ledger-${i}`} endpoint="/masters/ledgers" filter={{ usable: 'true', group: 'EXPENSE' }} searchable value={l.ledgerId}
                      label={(r) => `${r.code} · ${r.name}`} current={was?.ledger ?? null} onChange={(v, row) => onChange(i, { ledgerId: v ?? '', ledgerName: row ? `${row.code} · ${row.name}` : '' })} />
                  </td>
                  <td className="px-2 py-1"><Input aria-label={`Description, expense line ${i + 1}`} maxLength={300} value={l.description} onChange={(e) => onChange(i, { description: e.target.value })} /></td>
                  <td className="min-w-40 px-2 py-1">
                    <RefSelect<HsnPick> id={`expense-sac-${i}`} endpoint="/masters/hsn" searchable allowEmpty emptyLabel="None" value={l.hsnId}
                      label={(h) => `${h.code}${h.description ? ` · ${h.description}` : ''}`} current={was?.hsn && was.hsnId ? { id: was.hsnId, code: was.hsn.code } : null}
                      onChange={(v, row) => onChange(i, { hsnId: v ?? '', hsnCode: row?.code ?? '' })} />
                  </td>
                  <td className="px-2 py-1">
                    <Select aria-label={`Tax category, expense line ${i + 1}`} value={l.taxCategory} onChange={(e) => onChange(i, { taxCategory: e.target.value })}>
                      <option value="">As the SAC code</option>
                      {TAX_CATEGORY_CODES.map((c) => <option key={c} value={c}>{TAX_CATEGORIES[c]}</option>)}
                    </Select>
                  </td>
                  <td className="px-2 py-1"><Input aria-label={`Quantity, expense line ${i + 1}`} className="w-20 text-right" type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => onChange(i, { qty: e.target.value })} /></td>
                  <td className="px-2 py-1"><Input aria-label={`Rate, expense line ${i + 1}`} className="w-28 text-right" type="number" min={0} step="0.0001" value={l.rate} onChange={(e) => onChange(i, { rate: e.target.value })} /></td>
                  <td className="px-2 py-1"><Input aria-label={`Discount, expense line ${i + 1}`} className="w-20 text-right" type="number" min={0} max={100} step="0.01" value={l.discPct} onChange={(e) => onChange(i, { discPct: e.target.value })} /></td>
                  <td className="px-2 py-1"><Input aria-label={`Remarks, expense line ${i + 1}`} maxLength={500} value={l.remarks} onChange={(e) => onChange(i, { remarks: e.target.value })} /></td>
                  <td className="px-2 py-1"><Button type="button" size="sm" variant="ghost" onClick={() => onRemove(i)}>Remove</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!!lines.length && <p className="text-sm" role="status" aria-label="Expense value">Expense value before GST <strong>{formatINR(total)}</strong> <span className="text-xs text-muted-foreground">(GST from the SAC code's slab is added when saved)</span></p>}
    </Card>
  );
}
