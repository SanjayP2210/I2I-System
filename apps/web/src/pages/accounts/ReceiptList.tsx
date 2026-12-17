import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES, RECEIPT_MODES, ReceiptMode } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { Page, ReceiptRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, Card, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<ReceiptRow>();

/** /accounts/receipts: money received from customers in the branch and year, with what each allocates and leaves as advance. */
export default function ReceiptList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<ReceiptRow>('receipt', '/accounts/receipts', ['status', 'partyId', 'from', 'to']);
  const data = list.query.data as (Page<ReceiptRow> & { summary?: { amount: string; allocated: string } }) | undefined;
  const rows = data?.items ?? [];
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not posted)'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.party.name, { id: 'party', header: 'Party' }),
    col.accessor((r) => r.ledger.name, { id: 'ledger', header: 'Bank or cash' }),
    col.accessor('mode', { header: 'Mode', cell: (c) => (c.getValue() ? RECEIPT_MODES[c.getValue() as ReceiptMode] ?? c.getValue() : '—') }),
    col.accessor((r) => r.order?.docNo ?? '', { id: 'order', header: 'For order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor('amount', { header: 'Amount', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('allocatedAmount', { header: 'Allocated', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('advance', { header: 'Advance', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <AccStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Receipts" description="Money received from customers: allocated to their open bills, oldest first unless chosen; what is left stays as an advance"
        actions={can(user, 'acc.receipt.create') && <Link to="/accounts/receipts/new"><Button><Plus className="h-4 w-4" /> New receipt</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} exportPermission="acc.receipt.export" searchPlaceholder="Search number or party" />
      {data?.summary && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Received <strong>{formatINR(data.summary.amount)}</strong></span>
          <span>Allocated <strong>{formatINR(data.summary.allocated)}</strong></span>
          <span>Advance <strong>{formatINR(Number(data.summary.amount) - Number(data.summary.allocated))}</strong></span>
        </Card></div>
      )}
      <DataTable columns={columns} rows={rows} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/receipts/${r.id}`)}
        empty="No receipts in this branch and year." />
    </>
  );
}
