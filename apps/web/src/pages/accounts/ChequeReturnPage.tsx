import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accDocActionRefusal, chequeReturnRefusal, RECEIPT_MODES, ReceiptMode } from '@erp/shared';
import { api, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { fyLabel } from '@/lib/workContext';
import type { ChequeReturn, ChequeReturnBill, ReturnableReceipt } from '@/lib/types';
import { SaveError } from '@/components/form';
import { SearchBox } from '@/components/DataTable';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { AccActions, AccStatusBadge, PostingsTable } from './accountsUi';
import { GridCard, Td } from './payablesUi';

const PATH = '/accounts/cheque-returns';

/**
 * /accounts/cheque-returns/new and /:id (Phase 6 follow-up): pick the receipt the bank sent back (of any year of the branch),
 * give the day and the bank's reason. Approval posts Dr party, Cr bank in the working year and opens the receipt's bills
 * again. ?receiptId= (from a receipt) starts with that receipt.
 */
export default function ChequeReturnPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const doc = useQuery({ queryKey: ['cheque-return', id], queryFn: () => api<ChequeReturn>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'acc.cheque_return.create') : !!d && can(user, 'acc.cheque_return.edit') && !accDocActionRefusal('Cheque return', d.status, 'edit');
  const [form, setForm] = useState({ docDate: new Date().toISOString().slice(0, 10), receiptId: params.get('receiptId') ?? '', returnReason: '', remarks: '' });
  const [q, setQ] = useState('');
  useEffect(() => { if (d) setForm({ docDate: d.docDate.slice(0, 10), receiptId: d.receiptId, returnReason: d.returnReason, remarks: d.remarks ?? '' }); }, [d]);
  const asked = isNew && !q ? params.get('receiptId') ?? undefined : undefined;
  const receipts = useQuery({ queryKey: ['cheque-return', 'receipts', q, asked], queryFn: () => api<{ items: ReturnableReceipt[] }>(`${PATH}/receipts${qs({ q: q || undefined, receiptId: asked })}`), enabled: editable && isNew });
  const chosen = receipts.data?.items.find((r) => r.id === form.receiptId);

  const done = async (r: ChequeReturn) => {
    qc.setQueryData(['cheque-return', r.id], r);
    await qc.invalidateQueries({ queryKey: ['cheque-return'], refetchType: 'all', predicate: (x) => x.queryKey[1] !== r.id });
    await qc.invalidateQueries({ queryKey: ['receipt'] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const save = useMutation({
    mutationFn: () => api<ChequeReturn>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: { docDate: form.docDate, receiptId: form.receiptId, returnReason: form.returnReason.trim(), remarks: form.remarks.trim() || undefined, ...(d ? { rowVersion: d.rowVersion } : {}) } }),
    onSuccess: done,
  });
  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const receipt = d?.receipt ?? chosen;
  const problem = !form.receiptId || !receipt ? 'Choose the receipt that came back' : !form.docDate ? 'Give the date of the return'
    : !form.returnReason.trim() ? 'Say why the bank returned it'
      : chequeReturnRefusal({ status: 'AU', mode: receipt.mode, docNo: receipt.docNo, docDate: receipt.docDate }, form.docDate)?.message ?? null;

  return (
    <>
      <PageHeader title={isNew ? 'New cheque return' : d!.docNo ? `Cheque return ${d!.docNo}` : 'Cheque return (not posted yet)'}
        description={d ? `${d.party.name} · ${formatINR(d.amount)}` : 'A receipt the bank sent back: it is reversed in this year and its bills are open again'}
        actions={d && <><AccStatusBadge status={d.status} /><PrintButton doc="cheque-returns" id={d.id} /></>} />
      {d && <AccActions<ChequeReturn> path={PATH} resource="acc.cheque_return" label="Cheque return" d={d} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          {isNew && (
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold">The receipt that came back</h2>
              <SearchBox value={q} onChange={setQ} placeholder="Receipt number, party or cheque number" />
              {receipts.isLoading ? <Loading /> : (
                <ReceiptPicker rows={receipts.data?.items ?? []} value={form.receiptId} onChange={(receiptId) => setForm({ ...form, receiptId })} />
              )}
              <SaveError error={receipts.error} />
            </Card>
          )}
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Date of the return" htmlFor="docDate" hint="The day the bank debited it, in the working year"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => setForm({ ...form, docDate: e.target.value })} /></Field>
            <Field label="Returned because" htmlFor="returnReason" className="sm:col-span-2"><Input id="returnReason" maxLength={300} placeholder="As on the bank's memo, for example: funds insufficient" value={form.returnReason} onChange={(e) => setForm({ ...form, returnReason: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
          </Card>
          {chosen && <Bills title="Bills that will be open again" bills={chosen.allocations} />}
          {d?.reason && <Alert tone="info">{d.status === 'RJ' ? 'Rejected' : 'Note'}: {d.reason}</Alert>}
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
            <Info label="Number">{d.docNo ?? 'Given when posted'}</Info><Info label="Date of the return">{formatDate(d.docDate)}</Info>
            <Info label="Party">{d.party.code}: {d.party.name}</Info><Info label="Amount">{formatINR(d.amount)}</Info>
            <Info label="Receipt">{d.receipt.docNo} of {formatDate(d.receipt.docDate)} ({fyLabel(d.receipt.fyCode)})</Info><Info label="Bank account">{d.ledger.code}: {d.ledger.name}</Info>
            {d.receipt.bankDetails && <Info label="Instrument">{[d.receipt.bankDetails.instrumentNo, d.receipt.bankDetails.bankName].filter(Boolean).join(', ') || '—'}</Info>}
            <Info label="Returned because">{d.returnReason}</Info><Info label="Submitted by">{d.enteredByName ?? '—'}</Info><Info label="Approved by">{d.authByName ?? '—'}</Info>
            {d.remarks && <Info label="Remarks">{d.remarks}</Info>}{d.status === 'CN' && d.reason && <Info label="Cancelled because">{d.reason}</Info>}
          </Card>
          <Bills title={d.status === 'AU' ? 'Bills that are open again' : 'Bills the receipt settles now'} bills={d.bills} />
          <PostingsTable postings={d.postings} />
        </div>
      )}
    </>
  );
}

function ReceiptPicker({ rows, value, onChange }: { rows: ReturnableReceipt[]; value: string; onChange: (id: string) => void }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No posted bank receipt matches. A receipt not posted yet or a cash receipt is cancelled on its own page.</p>;
  return (
    <GridCard head={['', 'Receipt', 'Date', 'Year', 'Party', 'Mode', 'Amount']}>
      {rows.map((r) => (
        <tr key={r.id} className="border-t border-border">
          <Td><input type="radio" name="receipt" aria-label={`Receipt ${r.docNo}`} checked={value === r.id} onChange={() => onChange(r.id)} /></Td>
          <Td mono>{r.docNo}</Td><Td>{formatDate(r.docDate)}</Td><Td>{fyLabel(r.fyCode)}</Td><Td>{r.party.code} · {r.party.name}</Td>
          <Td>{RECEIPT_MODES[r.mode as ReceiptMode] ?? r.mode}{r.bankDetails?.instrumentNo ? ` ${r.bankDetails.instrumentNo}` : ''}</Td><Td right>{formatINR(r.amount)}</Td>
        </tr>
      ))}
    </GridCard>
  );
}

function Bills({ title, bills }: { title: string; bills: ChequeReturnBill[] }) {
  if (!bills.length) return <p className="text-sm text-muted-foreground">The receipt settled no bill: it was money on account.</p>;
  return (
    <GridCard title={title} head={['Bill', 'Date', 'Due', 'Amount']}>
      {bills.map((b, i) => <tr key={i} className="border-t border-border"><Td mono>{b.openItem.docNo ?? '—'}</Td><Td>{formatDate(b.openItem.docDate)}</Td><Td>{formatDate(b.openItem.dueDate)}</Td><Td right>{formatINR(b.amount)}</Td></tr>)}
    </GridCard>
  );
}
