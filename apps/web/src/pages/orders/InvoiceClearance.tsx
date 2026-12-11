import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { INVOICE_CLEARANCE_STATUSES, PAYMENT_STATUS_CODES, PAYMENT_STATUSES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { InvoiceClearanceRow, PaymentStatusCode } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { Info } from '../production/productionUi';
import { OrderStatusBadge } from './ordersUi';

const STATUS_TONE = { PENDING: 'warning', RELEASED: 'success', OVERRIDDEN: 'danger' } as const;
const PAY_TONE = { PENDING: 'warning', RECEIVED: 'success', CREDIT_OK: 'success' } as const;
const BASIS = { ADVANCE: 'Advance', CREDIT: 'Credit', FREE_REPLACEMENT: 'Free replacement' } as const;

/** Status and payment as coloured badges with their words (13: never colour alone). */
export const ClearanceBadge = ({ status }: { status: InvoiceClearanceRow['status'] }) => <Badge tone={STATUS_TONE[status]}>{INVOICE_CLEARANCE_STATUSES[status]}</Badge>;
export const PaymentBadge = ({ status }: { status: PaymentStatusCode }) => <Badge tone={PAY_TONE[status]}>{PAYMENT_STATUSES[status]}</Badge>;

const STATUS: FilterDef = { key: 'status', label: 'Status', options: [['PENDING', 'Pending'], ['RELEASED', 'Released (incl. override)'], ['OVERRIDDEN', 'Released by override']] };
const col = createColumnHelper<InvoiceClearanceRow>();
const columns = [
  col.accessor((r) => r.order.docNo, { id: 'order', header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.order.party.name, { id: 'party', header: 'Party', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('basis', { header: 'Basis', cell: (c) => `${BASIS[c.getValue()]}${c.getValue() === 'CREDIT' ? ` (${c.row.original.order.creditDays} days)` : ''}` }),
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
  const pending = r.status === 'PENDING';
  return (
    <>
      <PageHeader title={`Invoice clearance ${o.docNo}`} description={`${o.party.name} · ${BASIS[r.basis]}${r.basis === 'CREDIT' ? `, ${o.creditDays} days` : ''}`} actions={<ClearanceBadge status={r.status} />} />
      <div className="max-w-5xl space-y-4">
        {pending && (can(user, 'ord.invoice_clearance.approve') || can(user, 'ord.invoice_clearance.override')) && (
          <Card className="space-y-3">
            {r.stop ? <Alert tone="danger">Stopped: {r.stop.message}</Alert> : <Alert tone="success">The rule holds: this order can be released for invoicing.</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              {can(user, 'ord.invoice_clearance.approve') && <Button size="sm" disabled={act.isPending || !!r.stop} onClick={() => act.mutate('release')}>Release for invoicing</Button>}
              {can(user, 'ord.invoice_clearance.override') && r.stop && !overriding && <Button size="sm" variant="secondary" onClick={() => setOverriding(true)}>Override</Button>}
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

/** The payment-received marker (01 #40): what Invoice Clearance reads until Phase 4 brings receipts. */
function PaymentMarker({ row: r, onDone }: { row: InvoiceClearanceRow; onDone: () => Promise<void> }) {
  const { user } = useAuth();
  const o = r.order;
  const [status, setStatus] = useState<PaymentStatusCode>(o.paymentStatus);
  const [remarks, setRemarks] = useState(o.paymentStatusRemarks ?? '');
  const save = useMutation({
    mutationFn: () => api(`/orders/${o.id}/payment-status`, { method: 'PUT', json: { rowVersion: o.rowVersion, paymentStatus: status, remarks: remarks.trim() || undefined } }),
    onSuccess: onDone,
  });
  const editable = can(user, 'ord.payment_status.edit') && (o.status === 'A' || o.status === 'PE');
  return (
    <Card className="space-y-3 text-sm">
      <h2 className="text-sm font-semibold">Payment</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Info label="Payment status"><PaymentBadge status={o.paymentStatus} /></Info>
        <Info label="Marked">{o.paymentStatusAt ? formatDateTime(o.paymentStatusAt) : '—'}</Info>
        <Info label="Remarks">{o.paymentStatusRemarks ?? '—'}</Info>
      </div>
      {editable && (
        <form className="flex flex-wrap items-end gap-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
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
