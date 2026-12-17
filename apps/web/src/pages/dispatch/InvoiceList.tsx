import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import { INVOICE_STATUS_LABEL, INVOICE_STATUSES, INVOICE_TYPE_CODES, INVOICE_TYPES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { InvoiceRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { InvoiceStatusBadge, invoiceTypeName } from './dispatchUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: INVOICE_STATUSES.map((s) => [s, INVOICE_STATUS_LABEL[s]] as const) };
const TYPE: FilterDef = { key: 'invoiceType', label: 'Type', options: INVOICE_TYPE_CODES.map((t) => [t, INVOICE_TYPES[t].name] as const) };
const col = createColumnHelper<InvoiceRow>();
const columns = [
  col.accessor('docNo', { header: 'Invoice no', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? 'Not issued'}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor('invoiceType', { header: 'Type', cell: (c) => invoiceTypeName(c.getValue()) }),
  col.accessor((r) => r.order.docNo, { id: 'order', header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Bill to', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('invoiceTotal', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  col.accessor('status', { header: 'Status', cell: (c) => <InvoiceStatusBadge status={c.getValue()} /> }),
];

/** /dispatch/invoices: Invoice List (goods, service and free-replacement invoices of the branch and year). */
export default function InvoiceList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<InvoiceRow>('invoices', '/dispatch/invoices', ['status', 'invoiceType', 'from', 'to']);
  return (
    <>
      <PageHeader title="Invoices" description="Invoices from orders released by Invoice Clearance: a draft is submitted, then approved, which gives it its number"
        actions={can(user, 'dis.invoice.create') && <Link to="/dispatch/invoices/new"><Button><Plus className="h-4 w-4" /> New invoice</Button></Link>} />
      <ListTools list={list} filters={[STATUS, TYPE]} savedFilters={false} searchPlaceholder="Search invoice no, order no or party" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/dispatch/invoices/${r.id}`)}
        empty="No invoices in this branch and year." />
    </>
  );
}
