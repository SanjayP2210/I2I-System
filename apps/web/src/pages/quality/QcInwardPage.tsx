import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QC_INWARD_STATUS_LABEL, qcInwardActionRefusal, REJECTION_MEMO_STATUS_LABEL } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { PrintButton } from '@/components/PrintButton';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { hidesCost } from '../stores/openingStockForm';
import { DocStatusBadge, StockTypeBadge } from '../stores/storesUi';
import { ActionBar } from './ActionBar';
import { emptyQcForm, formFromQc, FromGrn, linesFromGrn, QC_ACT_LABEL, qcActions, qcBody, QcForm, qcFormProblem, QcInward, Ref } from './qcForm';

const PATH = '/quality/inward';

/**
 * /quality/inward/new?grnId= and /:id (08 QC Inward; 12 Stores "QC Inward form: GAM Header"): the form while a draft or
 * rejected (header: date, GRN, vendor, godown, ref, remarks; lines: item, stock type, GRN quantity, accepted and
 * rejected quantity with a reason, location; rejected-stock location), otherwise the record with its actions. The
 * inspector submits (QC By); another user approves (Auth By): accepted goods become fresh stock, rejected goods rejected
 * stock with a rejection memo each.
 */
export default function QcInwardPage() {
  const { id = 'new' } = useParams();
  const [params] = useSearchParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const doc = useQuery({ queryKey: ['qc-inward', id], queryFn: () => api<QcInward>(`${PATH}/${id}`), enabled: !isNew });
  const d = doc.data;
  const editable = isNew ? can(user, 'qc.inward.create') : !!d && can(user, 'qc.inward.edit') && !qcInwardActionRefusal(d.status, 'edit');
  const [form, setForm] = useState<QcForm>(emptyQcForm(params.get('grnId') ?? ''));
  const grnId = d?.grnId ?? form.grnId;
  const grns = useQuery({ queryKey: ['qc-grns'], queryFn: () => api<Page<{ id: string; docNo: string; qcPending: number; vendor: Ref }>>('/stores/grn?status=AU&pageSize=100'), enabled: isNew && editable });
  const from = useQuery({ queryKey: ['qc-from-grn', grnId, id], queryFn: () => api<FromGrn>(`${PATH}/from-grn/${grnId}${isNew ? '' : `?gamId=${id}`}`), enabled: editable && !!grnId });
  const reasons = useQuery({ queryKey: ['rejection-reasons-active'], queryFn: () => api<Page<Ref>>('/quality/rejection-reasons?active=true&pageSize=100'), enabled: editable });
  useEffect(() => { if (d) setForm((f) => ({ ...formFromQc(d), lines: f.lines })); }, [d]);
  useEffect(() => { if (from.data) setForm((f) => linesFromGrn(f, from.data, d)); }, [from.data, d]);
  const set = (patch: Partial<QcForm>) => setForm((f) => ({ ...f, ...patch }));
  const setLine = (i: number, patch: Partial<QcForm['lines'][number]>) => setForm((f) => ({ ...f, lines: f.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const done = async (r: QcInward) => {
    qc.setQueryData(['qc-inward', r.id], r);
    await qc.invalidateQueries({ queryKey: ['qc-inward'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id });
    for (const k of ['qc-pending', 'qc-from-grn', 'rejection-memos', 'grn', 'grn-pending', 'stock-statement']) await qc.invalidateQueries({ queryKey: [k] });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const problem = qcFormProblem(form);
  const save = useMutation({ mutationFn: () => api<QcInward>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: qcBody(form, d?.rowVersion) }), onSuccess: done });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const anyRejected = form.lines.some((l) => Number(l.rejectedQty) > 0);
  const note = d?.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the inspector (QC By) cannot approve it.`
    : d?.status === 'AU' ? 'Accepted goods are usable stock; rejected goods are in rejected stock and never usable. Each rejected line has a rejection memo.' : null;

  return (
    <>
      <PageHeader title={isNew ? 'New QC inward (GAM)' : `GAM ${d!.docNo}`} description={d ? `${d.branch.name} · GRN ${d.grn.docNo}` : 'Inspect goods on QC hold: accept or reject each line'}
        actions={d && <><DocStatusBadge status={d.status} labels={QC_INWARD_STATUS_LABEL} /><PrintButton doc="qc-inward" id={d.id} /></>} />
      {d && <ActionBar path={PATH} d={d} available={qcActions(user, d)} labels={QC_ACT_LABEL} note={note} onDone={done} />}
      {editable && (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-4">
            <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" value={form.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
            <Field label="GRN" htmlFor="grnId" className="sm:col-span-2">
              {isNew ? (
                <Select id="grnId" value={form.grnId} onChange={(e) => setForm({ ...form, grnId: e.target.value, lines: [], rejectedLocationId: '' })}>
                  <option value="">Choose a GRN waiting for QC</option>
                  {grns.data?.items.filter((g) => g.qcPending > 0 || g.id === form.grnId).map((g) => <option key={g.id} value={g.id}>{g.docNo} · {g.vendor.name} · {formatNumber(g.qcPending)} waiting</option>)}
                </Select>
              ) : <Input id="grnId" disabled value={d!.grn.docNo} />}
            </Field>
            <Field label="Vendor / godown" htmlFor="vendor"><Input id="vendor" disabled value={from.data ? `${from.data.vendor.name} / ${from.data.godown.code}` : ''} /></Field>
            <Field label="Ref no" htmlFor="refNo"><Input id="refNo" maxLength={100} value={form.refNo} onChange={(e) => set({ refNo: e.target.value })} /></Field>
            <Field label="Ref date" htmlFor="refDate"><Input id="refDate" type="date" value={form.refDate} onChange={(e) => set({ refDate: e.target.value })} /></Field>
            {anyRejected && (
              <Field label="Rejected goods go to" htmlFor="rejectedLocationId" className="sm:col-span-2" hint="A rejected-stock location of the godown: never usable stock">
                <Select id="rejectedLocationId" value={form.rejectedLocationId} onChange={(e) => set({ rejectedLocationId: e.target.value })}>
                  <option value="">Choose</option>
                  {from.data?.rejectedLocations.map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
                </Select>
              </Field>
            )}
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-4"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
          </Card>
          {from.error && <Alert>{errorText(from.error)}</Alert>}
          {form.lines.length > 0 && (
            <Card className="space-y-3">
              <p className="text-xs text-muted-foreground">Accepted plus rejected is what you inspect now; leave a line at 0 to keep it on QC hold.</p>
              {form.lines.map((l, i) => (
                <div key={l.grnLineId} className="grid items-end gap-2 lg:grid-cols-[2fr_7rem_7rem_7rem_2fr_2fr]">
                  <Field label={`Item, line ${i + 1}`} htmlFor={`item-${i}`}><Input id={`item-${i}`} disabled value={l.label} /></Field>
                  <Field label="Waiting" htmlFor={`wait-${i}`}><Input id={`wait-${i}`} disabled value={formatNumber(l.waiting)} /></Field>
                  <Field label="Accepted" htmlFor={`acc-${i}`}><Input id={`acc-${i}`} type="number" min={0} step="0.0001" value={l.acceptedQty} onChange={(e) => setLine(i, { acceptedQty: e.target.value })} /></Field>
                  <Field label="Rejected" htmlFor={`rej-${i}`}><Input id={`rej-${i}`} type="number" min={0} step="0.0001" value={l.rejectedQty} onChange={(e) => setLine(i, { rejectedQty: e.target.value })} /></Field>
                  <Field label="Rejection reason" htmlFor={`reason-${i}`}>
                    <Select id={`reason-${i}`} value={l.rejectionReasonId} disabled={!(Number(l.rejectedQty) > 0)} onChange={(e) => setLine(i, { rejectionReasonId: e.target.value })}>
                      <option value="">—</option>
                      {reasons.data?.items.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                    </Select>
                  </Field>
                  <Field label="Remarks" htmlFor={`rem-${i}`}><Input id={`rem-${i}`} maxLength={500} value={l.remarks} onChange={(e) => setLine(i, { remarks: e.target.value })} /></Field>
                </div>
              ))}
            </Card>
          )}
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
            <Info label="GRN"><Link className="underline" to={`/stores/grn/${d.grn.id}`}>{d.grn.docNo}</Link></Info>
            <Info label="Vendor">{d.vendor.name}</Info>
            <Info label="Godown">{d.godown.code}{d.rejectedLocation ? ` (rejected to ${d.rejectedLocation.code})` : ''}</Info>
            <Info label="Ref no and date">{d.refNo ?? '—'}{d.refDate ? `, ${formatDate(d.refDate)}` : ''}</Info>
            <Info label="Inspected / accepted / rejected">{formatNumber(d.totalQty)} / {formatNumber(d.totalAccepted)} / {formatNumber(d.totalRejected)}</Info>
            {!hide && d.totalValue !== undefined && <Info label="Value">{formatINR(d.totalValue)}</Info>}
            <Info label="QC by">{d.qcByName ?? '—'}</Info>
            <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
            {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
            {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item and part code</th><th className="px-3 py-2">Stock type</th><th className="px-3 py-2 text-right">GRN qty</th>
                  <th className="px-3 py-2 text-right">Accepted</th><th className="px-3 py-2 text-right">Rejected</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2">Location</th><th className="px-3 py-2">Rejection memo</th></tr>
              </thead>
              <tbody>
                {d.lines.map((l) => {
                  const memo = d.rejectionMemos.find((m) => m.qcInwardLineId === l.id);
                  return (
                    <tr key={l.id} className="border-t border-border">
                      <td className="px-3 py-2">{l.seq}</td>
                      <td className="px-3 py-2"><span className="font-mono text-xs">{l.item.code}</span> · {l.item.name}{l.remarks && <span className="block text-xs text-muted-foreground">{l.remarks}</span>}</td>
                      <td className="px-3 py-2"><StockTypeBadge type="QC_HOLD" /></td>
                      <td className="px-3 py-2 text-right">{formatNumber(l.grnQty)} {l.uom.code}</td>
                      <td className="px-3 py-2 text-right">{formatNumber(l.acceptedQty)}</td>
                      <td className="px-3 py-2 text-right">{formatNumber(l.rejectedQty)}</td>
                      <td className="px-3 py-2">{l.rejectionReason ? `${l.rejectionReason.code} · ${l.rejectionReason.name}` : '—'}</td>
                      <td className="px-3 py-2">{l.location?.code ?? 'Whole godown'}</td>
                      <td className="px-3 py-2">{memo ? <Link className="font-mono text-xs underline" to={`/quality/rejection-memos/${memo.id}`}>{memo.docNo}</Link> : '—'}
                        {memo && <span className="ml-1 text-xs text-muted-foreground">{REJECTION_MEMO_STATUS_LABEL[memo.status as 'DR'] ?? memo.status}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}
    </>
  );
}

