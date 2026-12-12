import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { ACC_DOC_STATUS_LABEL, ACC_DOC_STATUSES, MATCH_STATUSES, MatchStatus, VENDOR_BILL_KINDS, VendorBillKind } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { AccRef, Page, VendorBillRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { Button, Field, Input, PageHeader } from '@/components/ui';
import { AccStatusBadge } from './accountsUi';
import { MatchBadge, TotalsBar } from './payablesUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: ACC_DOC_STATUSES.map((s) => [s, ACC_DOC_STATUS_LABEL[s]] as const) };
const MATCH: FilterDef = { key: 'matchStatus', label: 'Match', options: (Object.keys(MATCH_STATUSES) as MatchStatus[]).map((s) => [s, MATCH_STATUSES[s]] as const) };
const KIND: FilterDef = { key: 'kind', label: 'Kind', options: (Object.keys(VENDOR_BILL_KINDS) as VendorBillKind[]).map((k) => [k, VENDOR_BILL_KINDS[k]] as const) };
const col = createColumnHelper<VendorBillRow>();
const docLink = (r: { id: string; docNo: string | null } | null, base: string) => (r ? <Link className="font-mono text-xs underline" to={`${base}/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.docNo ?? '—'}</Link> : '—');

/** /accounts/vendor-bills: purchase bills of the branch and year with their three-way match, TDS and what is payable. */
export default function VendorBillList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<VendorBillRow>('vendor-bill', '/accounts/vendor-bills', ['status', 'kind', 'vendorId', 'matchStatus', 'from', 'to']);
  const data = list.query.data as (Page<VendorBillRow> & { summary?: { billTotal: string; tdsAmount: string; netPayable: string } }) | undefined;
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? '(not posted)'}</span> }),
    col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.vendor.name, { id: 'vendor', header: 'Vendor' }),
    col.accessor('kind', { header: 'Kind', cell: (c) => (c.getValue() === 'EXPENSE' ? 'Expense' : 'Goods') }),
    col.accessor('billNo', { header: 'Vendor bill no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('billDate', { header: 'Bill date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('dueDate', { header: 'Due', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.po?.docNo ?? '', { id: 'po', header: 'PO', cell: (c) => docLink(c.row.original.po, '/purchase/orders') }),
    col.accessor((r) => r.grn?.docNo ?? '', { id: 'grn', header: 'GRN', cell: (c) => docLink(c.row.original.grn, '/stores/grn') }),
    col.accessor('matchStatus', { header: 'Match', cell: (c) => <MatchBadge status={c.getValue()} /> }),
    col.accessor('billTotal', { header: 'Bill total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('tdsAmount', { header: 'TDS', cell: (c) => (Number(c.getValue()) ? formatINR(c.getValue()) : ''), meta: { align: 'right' } }),
    col.accessor('netPayable', { header: 'Net payable', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('status', { header: 'Status', cell: (c) => <AccStatusBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Vendor Bills" description="Purchase bills booked against GRN lines (matched to the QC accepted quantity and the PO rate before they post) or against expense heads (freight, repairs, rent, power, services)"
        actions={can(user, 'acc.vendor_bill.create') && <Link to="/accounts/vendor-bills/new"><Button><Plus className="h-4 w-4" /> New vendor bill</Button></Link>} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="Vendor" htmlFor="vendorId" className="min-w-64">
          <RefSelect<AccRef & { isActive?: boolean }> id="vendorId" endpoint="/masters/parties" filter={{ vendor: 'true' }} searchable allowEmpty emptyLabel="All vendors"
            value={list.filters.vendorId ?? ''} label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('vendorId', v ?? '')} />
        </Field>
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </div>
      <ListTools list={list} filters={[STATUS, KIND, MATCH]} savedFilters={false} exportPermission="acc.vendor_bill.export" searchPlaceholder="Search number, vendor bill no or vendor" />
      {data?.summary && (
        <TotalsBar>
          <span>Bill total <strong>{formatINR(data.summary.billTotal)}</strong></span>
          <span>TDS <strong>{formatINR(data.summary.tdsAmount)}</strong></span>
          <span>Net payable <strong>{formatINR(data.summary.netPayable)}</strong></span>
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/vendor-bills/${r.id}`)}
        empty="No vendor bills in this branch and year." />
    </>
  );
}
