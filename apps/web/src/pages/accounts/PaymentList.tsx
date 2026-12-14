import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES, RECEIPT_MODES, ReceiptMode } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, Page, PaymentRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Button, Field, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';
import { TotalsBar } from './payablesUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<PaymentRow>();

/** /accounts/vendor-payments: money paid to vendors in the branch and year, with TDS, what each settles and what stays as an advance. */
export default function PaymentList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<PaymentRow>('payment', '/accounts/payments', ['status', 'partyId']);
  const data = list.query.data as (Page<PaymentRow> & { summary?: { amount: string; tdsAmount: string; netAmount: string; allocated: string } }) | undefined;
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not posted)'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Vendor' }),
    col.accessor((r) => r.ledger.name, { id: 'ledger', header: 'Bank or cash' }),
    col.accessor('mode', { header: 'Mode', cell: (c) => (c.getValue() ? RECEIPT_MODES[c.getValue() as ReceiptMode] ?? c.getValue() : '—') }),
    col.accessor('amount', { header: 'Amount', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('tdsAmount', { header: 'TDS', cell: (c) => (Number(c.getValue()) ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('netAmount', { header: 'Paid from bank', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('allocatedAmount', { header: 'Allocated', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('advance', { header: 'Advance', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <AccStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Vendor Payments" description="Money paid to vendors: allocated to their open bills, oldest first unless chosen; what is left stays as an advance"
        actions={can(user, 'acc.payment.create') && <Link to="/accounts/vendor-payments/new"><Button><Plus className="h-4 w-4" /> New payment</Button></Link>} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Vendor" htmlFor="partyId" className="min-w-64">
          <RefSelect<AccRef & { isActive?: boolean }> id="partyId" endpoint="/masters/parties" filter={{ vendor: 'true' }} searchable allowEmpty emptyLabel="All vendors"
            value={list.filters.partyId ?? ''} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('partyId', v ?? '')} />
        </Field>
      </div>
      <ListTools list={list} filters={[STATUS]} savedFilters={false} exportPermission="acc.payment.export" searchPlaceholder="Search number or vendor" />
      {data?.summary && (
        <TotalsBar>
          <span>Amount <strong>{formatINR(data.summary.amount)}</strong></span>
          <span>TDS <strong>{formatINR(data.summary.tdsAmount)}</strong></span>
          <span>Paid from bank <strong>{formatINR(data.summary.netAmount)}</strong></span>
          <span>Allocated <strong>{formatINR(data.summary.allocated)}</strong></span>
          <span>Advance <strong>{formatINR(Number(data.summary.amount) - Number(data.summary.allocated))}</strong></span>
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/vendor-payments/${r.id}`)}
        empty="No vendor payments in this branch and year." />
    </>
  );
}
