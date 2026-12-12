import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GATE_PASS_STATUS_LABEL, REJECTION_MEMO_STATUS_LABEL, rejectionMemoActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { ActionBar } from './ActionBar';
import { canReopen, canReturn, MEMO_ACT_LABEL, memoActions, Ref, RejectionMemo } from './qcForm';

const PATH = '/quality/rejection-memos';

/**
 * /quality/rejection-memos/:id: the memo of one rejected GAM line (vendor, item, rejected quantity, reason) with its
 * approval; Stores sends the goods back on a return gate pass (clears the rejected balance); the buyer decides whether
 * the quantity reopens on the PO for replacement (never automatic). Full page, no pop-ups.
 */
export default function RejectionMemoPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['rejection-memo', id], queryFn: () => api<RejectionMemo>(`${PATH}/${id}`) });
  const d = doc.data;
  const editable = !!d && can(user, 'qc.rejection_memo.edit') && !rejectionMemoActionRefusal(d.status, 'edit');
  const reasons = useQuery({ queryKey: ['rejection-reasons-active'], queryFn: () => api<Page<Ref>>('/quality/rejection-reasons?active=true&pageSize=100'), enabled: editable });
  const [edit, setEdit] = useState({ rejectionReasonId: '', remarks: '' });
  const [ret, setRet] = useState({ docDate: new Date().toISOString().slice(0, 10), qty: '', vehicleNo: '' });
  const [reopen, setReopen] = useState({ qty: '', reason: '' });
  useEffect(() => { if (d) setEdit({ rejectionReasonId: d.rejectionReasonId, remarks: d.remarks ?? '' }); }, [d]);
  const done = async (r: RejectionMemo) => {
    qc.setQueryData(['rejection-memo', r.id], r);
    for (const k of ['rejection-memos', 'supplier-rejections', 'qc-inward', 'purchase-orders', 'po-lines', 'grn-pending']) await qc.invalidateQueries({ queryKey: [k] });
  };
  const save = useMutation({ mutationFn: () => api<RejectionMemo>(`${PATH}/${id}`, { method: 'PUT', json: { rowVersion: d!.rowVersion, rejectionReasonId: edit.rejectionReasonId, remarks: edit.remarks.trim() || undefined } }), onSuccess: done });
  const makeReturn = useMutation({
    mutationFn: () => api<{ id: string }>(`${PATH}/${id}/return-gate-pass`, { method: 'POST', json: { docDate: ret.docDate, ...(ret.qty ? { qty: Number(ret.qty) } : {}), ...(ret.vehicleNo.trim() ? { vehicleNo: ret.vehicleNo.trim() } : {}) } }),
    onSuccess: async (gp) => { await qc.invalidateQueries({ queryKey: ['gate-passes'] }); navigate(`/stores/gate-passes/${gp.id}`); },
  });
  const doReopen = useMutation({
    mutationFn: () => api<RejectionMemo>(`${PATH}/${id}/reopen-po`, { method: 'POST', json: { rowVersion: d!.rowVersion, reason: reopen.reason.trim(), ...(reopen.qty ? { qty: Number(reopen.qty) } : {}) } }),
    onSuccess: done,
  });

  if (doc.isLoading) return <Loading />;
  if (doc.error || !d) return <Alert>{errorText(doc.error)}</Alert>;
  const note = d.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who submitted it cannot approve it.`
    : d.status === 'AU' ? 'On record until the goods go back to the vendor on a return gate pass.' : d.status === 'CL' ? 'All rejected goods went back to the vendor.' : null;

  return (
    <>
      <PageHeader title={`Rejection memo ${d.docNo}`} description={`${d.branch.name} · GAM ${d.qcInward.docNo}`} actions={<DocStatusBadge status={d.status} labels={REJECTION_MEMO_STATUS_LABEL} />} />
      <ActionBar path={PATH} d={d} available={memoActions(user, d)} labels={MEMO_ACT_LABEL} note={note} onDone={done} />
      <div className="max-w-5xl space-y-4">
        <Card className="grid gap-3 text-sm sm:grid-cols-4">
          <Info label="Date">{formatDate(d.docDate)}</Info>
          <Info label="Vendor">{d.vendor.name}</Info>
          <Info label="Item"><span className="font-mono text-xs">{d.item.code}</span> · {d.item.name}</Info>
          <Info label="Reason">{d.rejectionReason.code} · {d.rejectionReason.name}</Info>
          <Info label="Rejected / returned / to return">{formatNumber(d.qty)} / {formatNumber(d.returnedQty)} / {formatNumber(d.pendingReturn)}</Info>
          <Info label="Held at">{d.godown.code}{d.location ? ` / ${d.location.code}` : ''} (rejected stock)</Info>
          {d.amount !== undefined && <Info label="Value">{formatINR(d.amount)}</Info>}
          <Info label="GAM / GRN"><Link className="underline" to={`/quality/inward/${d.qcInward.id}`}>{d.qcInward.docNo}</Link> / <Link className="underline" to={`/stores/grn/${d.grnLine.doc.id}`}>{d.grnLine.doc.docNo}</Link></Info>
          <Info label="PO">{d.poLine ? <Link className="underline" to={`/purchase/orders/${d.poLine.doc.id}`}>{d.poLine.doc.docNo}</Link> : 'Received without a PO'}</Info>
          <Info label="Reopened on PO">{Number(d.reopenedQty) ? `${formatNumber(d.reopenedQty)}: ${d.reopenReason} (${d.reopenedByName}, ${formatDateTime(d.reopenedAt)})` : 'Not reopened'}</Info>
          <Info label="Entry by">{d.enteredByName ?? '—'}</Info>
          <Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>
          {d.remarks && <Info label="Remarks">{d.remarks}</Info>}
          {d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
        </Card>

        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Card className="grid gap-3 sm:grid-cols-3">
              <Field label="Reason" htmlFor="rejectionReasonId">
                <Select id="rejectionReasonId" value={edit.rejectionReasonId} onChange={(e) => setEdit({ ...edit, rejectionReasonId: e.target.value })}>
                  {reasons.data?.items.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                </Select>
              </Field>
              <Field label="Remarks" htmlFor="memoRemarks" className="sm:col-span-2"><Textarea id="memoRemarks" rows={2} maxLength={1000} value={edit.remarks} onChange={(e) => setEdit({ ...edit, remarks: e.target.value })} /></Field>
            </Card>
            <SaveError error={save.error} />
            <Button type="submit" size="sm" disabled={save.isPending}>Save</Button>
          </form>
        )}

        {canReturn(user, d) && (
          <form onSubmit={(e) => { e.preventDefault(); makeReturn.mutate(); }}>
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold">Return the rejected goods to the vendor</h2>
              <p className="text-xs text-muted-foreground">Makes a draft non-returnable gate pass (return type). Its approval takes the goods out of rejected stock and clears the balance.</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Date" htmlFor="retDate"><Input id="retDate" type="date" value={ret.docDate} onChange={(e) => setRet({ ...ret, docDate: e.target.value })} /></Field>
                <Field label="Quantity" htmlFor="retQty" hint={`Blank: all ${formatNumber(d.pendingReturn)}`}><Input id="retQty" type="number" min={0} step="0.0001" value={ret.qty} onChange={(e) => setRet({ ...ret, qty: e.target.value })} /></Field>
                <Field label="Vehicle no" htmlFor="retVehicle"><Input id="retVehicle" maxLength={50} value={ret.vehicleNo} onChange={(e) => setRet({ ...ret, vehicleNo: e.target.value })} /></Field>
              </div>
              <SaveError error={makeReturn.error} />
              <Button type="submit" size="sm" disabled={makeReturn.isPending}>Create return gate pass</Button>
            </Card>
          </form>
        )}

        {canReopen(user, d) && (
          <form onSubmit={(e) => { e.preventDefault(); doReopen.mutate(); }}>
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold">Buyer's decision: reopen on the PO for replacement</h2>
              <p className="text-xs text-muted-foreground">Never automatic. The quantity becomes pending on the PO again and shows on order in the shortage list.</p>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Quantity" htmlFor="reopenQty" hint={`Blank: all ${formatNumber(d.qty)}`}><Input id="reopenQty" type="number" min={0} step="0.0001" value={reopen.qty} onChange={(e) => setReopen({ ...reopen, qty: e.target.value })} /></Field>
                <Field label="Reason" htmlFor="reopenReason" className="sm:col-span-3"><Input id="reopenReason" maxLength={500} value={reopen.reason} onChange={(e) => setReopen({ ...reopen, reason: e.target.value })} /></Field>
              </div>
              <SaveError error={doReopen.error} />
              <Button type="submit" size="sm" disabled={doReopen.isPending || !reopen.reason.trim()}>Reopen on PO</Button>
            </Card>
          </form>
        )}

        {d.gatePasses.length > 0 && (
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-3 py-2">Return gate pass</th><th className="px-3 py-2">Date</th><th className="px-3 py-2 text-right">Quantity</th><th className="px-3 py-2">Status</th></tr></thead>
              <tbody>
                {d.gatePasses.map((g) => (
                  <tr key={g.id} className="border-t border-border">
                    <td className="px-3 py-2"><Link className="font-mono text-xs underline" to={`/stores/gate-passes/${g.id}`}>{g.docNo}</Link></td>
                    <td className="px-3 py-2">{formatDate(g.docDate)}</td>
                    <td className="px-3 py-2 text-right">{formatNumber(g.totalQty)}</td>
                    <td className="px-3 py-2"><DocStatusBadge status={g.status} labels={GATE_PASS_STATUS_LABEL} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
        <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
      </div>
    </>
  );
}
