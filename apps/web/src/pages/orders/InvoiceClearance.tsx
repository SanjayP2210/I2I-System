import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { INVOICE_CLEARANCE_STATUSES, PAYMENT_STATUS_CODES, PAYMENT_STATUSES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { ClearancePaymentBasisCode, InvoiceClearanceRow, PaymentStatusCode } from '@/lib/types';
import { can } from '@/lib/permissions';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { Info } from '../production/productionUi';
import { OrderStatusBadge } from './ordersUi';
import { clearanceBasisText, clearanceControls, paymentMarkerEditable } from './invoiceClearanceRules';

const STATUS_TONE = { PENDING: 'warning', RELEASED: 'success', OVERRIDDEN: 'danger' } as const;
const PAY_TONE = { PENDING: 'warning', RECEIVED: 'success', CREDIT_OK: 'success' } as const;
/** How the payment step was met when the order was released (4a). */
const BASIS_TEXT: Record<ClearancePaymentBasisCode, string> = {
  RECEIPTS: 'Posted receipts cover the advance', MANUAL_MARKER: 'Manual payment marker (fallback)', CREDIT_TERMS: 'Credit terms', NO_PAYMENT_STEP: 'No payment step (free replacement)',
};

/** Status and payment as coloured badges with their words (13: never colour alone). */
export const ClearanceBadge = ({ status }: { status: InvoiceClearanceRow['status'] }) => <Badge tone={STATUS_TONE[status]}>{INVOICE_CLEARANCE_STATUSES[status]}</Badge>;
export const PaymentBadge = ({ status }: { status: PaymentStatusCode }) => <Badge tone={PAY_TONE[status]}>{PAYMENT_STATUSES[status]}</Badge>;

const STATUS: FilterDef = { key: 'status', label: 'Status', options: [['PENDING', 'Pending'], ['RELEASED', 'Released (incl. override)'], ['OVERRIDDEN', 'Released by override']] };
const col = createColumnHelper<InvoiceClearanceRow>();
const columns = [
  col.accessor((r) => r.order.docNo, { id: 'order', header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.order.party.name, { id: 'party', header: 'Party', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('basis', { header: 'Basis', cell: (c) => clearanceBasisText(c.row.original) }),
  col.accessor((r) => r.order.paymentStatus, { id: 'payment', header: 'Payment', cell: (c) => <PaymentBadge status={c.getValue()} /> }),
  col.accessor((r) => r.order.grandTotal, { id: 'total', header: 'Order total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  col.accessor('invoicedTotal', { header: 'Invoiced', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  col.accessor('status', { header: 'Status', cell: (c) => <ClearanceBadge status={c.getValue()} /> }),
  col.accessor((r) => r.stop?.message ?? '', { id: 'stop', header: 'Stopped because', cell: (c) => (c.getValue() ? <span className="text-xs text-destructive">{c.getValue()}</span> : '—') }),
];

/** /orders/invoice-clearance: the gate 2 worklist. Release, override and the payment marker are on the record. */
export function InvoiceClearanceList() {
  const navigate = useNavigate();
  const list = useServerList<InvoiceClearanceRow>('invoice-clearance', '/orders/invoice-clearance', ['status']);
  return (
    <>
      <PageHeader title="Invoice Clearance" description="Orders waiting to be released for invoicing: advance clients once paid, credit clients once their terms are met. Open one to act." />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search order number or party" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/orders/invoice-clearance/${r.id}`)}
        empty="Nothing waiting for invoice clearance in this branch and year." />
    </>
  );
}

/**
 * /orders/invoice-clearance/:id: the request's record view. Accounts marks the payment (ord.payment_status.edit);
 * order control releases it when the rule holds (another user than the order's maker); only the override right passes
 * the payment stop, with a reason that goes to the override log.
 */
export function InvoiceClearancePage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['invoice-clearance', id], queryFn: () => api<InvoiceClearanceRow>(`/orders/invoice-clearance/${id}`) });
  const r = doc.data;
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['invoice-clearance'], refetchType: 'all' }); };
  const [overriding, setOverriding] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: 'release' | 'override') => api<InvoiceClearanceRow>(`/orders/invoice-clearance/${id}/${a}`, { method: 'POST', json: { rowVersion: r!.rowVersion, ...(a === 'override' ? { reason: reason.trim() } : {}) } }),
    onSuccess: async (row) => { setOverriding(false); setReason(''); qc.setQueryData(['invoice-clearance', id], row); await refresh(); },
  });

  if (doc.isLoading) return <Loading />;
  if (doc.error || !r) return <Alert>{errorText(doc.error)}</Alert>;
  const o = r.order;
  const ctl = clearanceControls(user, r);
  return (
    <>
      <PageHeader title={`Invoice clearance ${o.docNo}`} description={`${o.party.name} · ${clearanceBasisText(r)}`} actions={<ClearanceBadge status={r.status} />} />
      <div className="max-w-5xl space-y-4">
        {ctl.show && (
          <Card className="space-y-3">
            {r.stop ? <Alert tone="danger">Stopped: {r.stop.message}</Alert> : <Alert tone="success">The rule holds: this order can be released for invoicing.</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              {ctl.release && <Button size="sm" disabled={act.isPending || !ctl.releaseEnabled} onClick={() => act.mutate('release')}>Release for invoicing</Button>}
              {ctl.override && !overriding && <Button size="sm" variant="secondary" onClick={() => setOverriding(true)}>Override</Button>}
              <span className="text-xs text-muted-foreground">The user who entered the order cannot release it.</span>
            </div>
            {overriding && (
              <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate('override'); }}>
                <Field label="Reason to override (kept in the override log)" htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>Override and release</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setOverriding(false)}>Back</Button>
              </form>
            )}
            <SaveError error={act.error} />
          </Card>
        )}
        <Card className="grid gap-3 text-sm sm:grid-cols-4">
          <Info label="Order"><Link className="underline" to={`/orders/${o.id}`}>{o.docNo}</Link></Info>
          <Info label="Order status"><OrderStatusBadge status={o.status} /></Info>
          <Info label="Order date">{formatDate(o.docDate)}</Info>
          <Info label="Delivery">{o.deliveryDate ? formatDate(o.deliveryDate) : '—'}</Info>
          <Info label="Order total">{formatINR(o.grandTotal)}</Info>
          <Info label="Invoiced so far">{formatINR(r.invoicedTotal)}</Info>
          <Info label="Order clearance (gate 1)">{o.clearedAt ? formatDateTime(o.clearedAt) : 'Not cleared'}</Info>
          <Info label="Production">{r.productionCompletedAt ? `Complete, ${formatDateTime(r.productionCompletedAt)}` : 'Not complete'}</Info>
          <Info label="Requested">{formatDateTime(r.requestedAt)}</Info>
          {r.releasedAt && <Info label={r.override ? 'Overridden' : 'Released'}>{formatDateTime(r.releasedAt)}</Info>}
          {r.overrideReason && <Info label="Override reason">{r.overrideReason}</Info>}
        </Card>
        <PaymentMarker row={r} onDone={refresh} />
      </div>
    </>
  );
}

/**
 * Payment: for an advance client, what posted receipts held for the order cover of the advance needed (4a: receipts are
 * the source). The payment-received marker (01 #40) stays as a manual fallback.
 */
function PaymentMarker({ row: r, onDone }: { row: InvoiceClearanceRow; onDone: () => Promise<void> }) {
  const { user } = useAuth();
  const o = r.order;
  const [status, setStatus] = useState<PaymentStatusCode>(o.paymentStatus);
  const [remarks, setRemarks] = useState(o.paymentStatusRemarks ?? '');
  const save = useMutation({
    mutationFn: () => api(`/orders/${o.id}/payment-status`, { method: 'PUT', json: { rowVersion: o.rowVersion, paymentStatus: status, remarks: remarks.trim() || undefined } }),
    onSuccess: onDone,
  });
  const editable = paymentMarkerEditable(user, o.status);
  return (
    <Card className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold">Payment</h2>
        {can(user, 'acc.receipt.create') && <Link className="text-sm text-primary underline" to={`/accounts/receipts/new?partyId=${o.party.id}&orderId=${o.id}`}>Enter a receipt</Link>}
      </div>
      {r.basis === 'ADVANCE' && r.payment && (
        <p role="status" aria-label="Receipts cover">
          Receipts cover <strong>{formatINR(r.payment.covered)}</strong> of <strong>{formatINR(r.payment.required)}</strong> needed
          {r.payment.coveredAt ? <span className="text-muted-foreground"> (covered {formatDateTime(r.payment.coveredAt)})</span> : null}
        </p>
      )}
      {r.basis === 'CREDIT' && r.credit && (
        <p role="status" aria-label="Credit position">
          Credit client: <strong>{r.credit.overdueBills}</strong> overdue bill{r.credit.overdueBills === 1 ? '' : 's'} for <strong>{formatINR(r.credit.overdue)}</strong>;
          owes <strong>{formatINR(r.credit.outstanding)}</strong>, this order adds <strong>{formatINR(r.credit.orderPending)}</strong>;
          credit limit {r.credit.creditLimit === null ? <strong>none</strong> : <strong>{formatINR(r.credit.creditLimit)}</strong>}.
        </p>
      )}
      {r.releasedAt && !r.override && r.paymentBasis && <Info label="Payment basis at release">{BASIS_TEXT[r.paymentBasis]}</Info>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Info label="Manual marker"><PaymentBadge status={o.paymentStatus} /></Info>
        <Info label="Marked">{o.paymentStatusAt ? formatDateTime(o.paymentStatusAt) : '—'}</Info>
        <Info label="Remarks">{o.paymentStatusRemarks ?? '—'}</Info>
      </div>
      {editable && (
        <form className="flex flex-wrap items-end gap-2 border-t border-border pt-3" aria-label="Manual marker (fallback)" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div className="w-full">
            <h3 className="text-sm font-medium">Manual marker (fallback)</h3>
            <p className="text-xs text-muted-foreground">Posted receipts held for this order are the source for the advance. Mark the payment by hand only when a receipt cannot be entered.</p>
          </div>
          <Field label="Mark payment" htmlFor="paymentStatus">
            <Select id="paymentStatus" value={status} onChange={(e) => setStatus(e.target.value as PaymentStatusCode)}>
              {PAYMENT_STATUS_CODES.map((s) => <option key={s} value={s}>{PAYMENT_STATUSES[s]}</option>)}
            </Select>
          </Field>
          <Field label="Remarks (receipt or cheque reference)" htmlFor="payRemarks" className="min-w-60 flex-1"><Input id="payRemarks" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={save.isPending || status === o.paymentStatus && remarks === (o.paymentStatusRemarks ?? '')}>Save payment status</Button>
        </form>
      )}
      <SaveError error={save.error} />
    </Card>
  );
}
