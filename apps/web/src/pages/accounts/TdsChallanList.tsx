import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import type { Page, TdsChallan } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Badge, Button, Field, Input, PageHeader } from '@/components/ui';
import { TotalsBar } from './payablesUi';

const ACTIVE: FilterDef = { key: 'isActive', label: 'Shown', options: [['true', 'Active'], ['false', 'Inactive'], ['all', 'All']] as const };
const col = createColumnHelper<TdsChallan>();

/** /accounts/tds-challans (4c-1): TDS paid to the government by challan in the branch and year, as entered from the bank's counterfoil. */
export default function TdsChallanList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<TdsChallan>('tds-challan', '/accounts/tds-challans', ['isActive', 'sectionCode', 'from', 'to']);
  const data = list.query.data as (Page<TdsChallan> & { summary?: { tdsAmount: string; total: string } }) | undefined;
  const columns = [
    col.accessor('challanDate', { header: 'Challan date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('challanNo', { header: 'Challan no', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('bsrCode', { header: 'BSR code', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('sectionCode', { header: 'Section' }),
    col.accessor((r) => `${formatDate(r.periodFrom)} to ${formatDate(r.periodTo)}`, { id: 'period', header: 'Period' }),
    col.accessor('paidOn', { header: 'Paid on', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('tdsAmount', { header: 'TDS', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('total', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor('isActive', { header: 'Status', cell: (c) => (c.getValue() ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>) }),
  ];
  return (
    <>
      <PageHeader title="TDS Challans" description="TDS paid to the government: challan number, date, BSR code and the period it pays; the TDS return matches deductions to them"
        actions={can(user, 'acc.tds_challan.create') && <Link to="/accounts/tds-challans/new"><Button><Plus className="h-4 w-4" /> New challan</Button></Link>} />
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <Field label="From" htmlFor="from"><Input id="from" type="date" className="w-auto" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="To" htmlFor="to"><Input id="to" type="date" className="w-auto" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
        <Field label="Section code" htmlFor="sectionCode">
          <Input id="sectionCode" className="w-32 font-mono uppercase" placeholder="e.g. 194C" defaultValue={list.filters.sectionCode ?? ''}
            onBlur={(e) => list.setFilter('sectionCode', e.target.value.trim().toUpperCase())} />
        </Field>
      </div>
      <ListTools list={list} filters={[ACTIVE]} savedFilters={false} exportPermission="acc.tds_challan.export" searchPlaceholder="Search challan no or BSR code" />
      {data?.summary && (
        <TotalsBar>
          <span>TDS <strong>{formatINR(data.summary.tdsAmount)}</strong></span>
          <span>Total paid <strong>{formatINR(data.summary.total)}</strong></span>
        </TotalsBar>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/tds-challans/${r.id}`)}
        empty="No TDS challans in this branch and year." />
    </>
  );
}
