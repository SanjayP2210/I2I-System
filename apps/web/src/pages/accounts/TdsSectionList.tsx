import { Link, useNavigate } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import type { TdsSection } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { APPROVAL_FILTER, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { TdsApprovalBadge } from './TdsSectionPage';

const col = createColumnHelper<TdsSection>();

/** /accounts/tds-sections: TDS sections with their dated rates (company-wide); a vendor bill takes the row in force on its invoice date. */
export default function TdsSectionList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<TdsSection>('tds-section', '/accounts/tds-sections', ['approvalStatus']);
  const columns = [
    col.accessor('code', { header: 'Section', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
    col.accessor('name', { header: 'Name' }),
    col.accessor('ratePct', { header: 'Rate %', cell: (c) => Number(c.getValue()), meta: { align: 'right' } }),
    col.accessor('onBasic', { header: 'On', cell: (c) => (c.getValue() ? 'Basic amount' : 'Bill total') }),
    col.accessor('effectiveFrom', { header: 'From', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('effectiveTo', { header: 'To', cell: (c) => (c.getValue() ? formatDate(c.getValue()!) : 'Open') }),
    col.accessor('approvalStatus', { header: 'Approval', cell: (c) => <TdsApprovalBadge status={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="TDS Sections" description="Tax deducted at source on vendor bills and payments: each section's rate by date, approved before use"
        actions={can(user, 'acc.tds_section.create') && <Link to="/accounts/tds-sections/new"><Button><Plus className="h-4 w-4" /> New TDS rate</Button></Link>} />
      <ListTools list={list} filters={[APPROVAL_FILTER]} savedFilters={false} exportPermission="acc.tds_section.export" searchPlaceholder="Search section or name" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/accounts/tds-sections/${r.id}`)}
        empty="No TDS sections yet." />
    </>
  );
}
