import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import { BOM_STATUS_LABEL, BOM_STATUSES } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import { BomRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { BomStatusBadge } from './productionUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: BOM_STATUSES.map((s) => [s, BOM_STATUS_LABEL[s]] as const) };
const col = createColumnHelper<BomRow>();
const columns = [
  col.accessor((r) => r.item.code, { id: 'code', header: 'Product code', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('name', { header: 'BOM name', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('revision', { header: 'Revision', cell: (c) => `R${c.getValue()}` }),
  col.accessor('lineCount', { header: 'Lines', meta: { align: 'right' } }),
  col.accessor('status', { header: 'Status', cell: (c) => <BomStatusBadge status={c.getValue()} /> }),
  col.accessor('updatedAt', { header: 'Changed', cell: (c) => formatDateTime(c.getValue()) }),
];

/** /production/boms: master BOMs, one per product model (Design). */
export default function BomList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<BomRow>('boms', '/production/boms', ['status']);
  return (
    <>
      <PageHeader title="Bill of Material" description="Master BOM of each standard product model, with revisions. Orders get a copy when they are authorised."
        actions={can(user, 'prd.bom.create') && <Link to="/production/boms/new"><Button><Plus className="h-4 w-4" /> New BOM</Button></Link>} />
      <ListTools list={list} filters={[STATUS]} savedFilters={false} searchPlaceholder="Search product code or name" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/production/boms/${r.id}`)}
        empty="No BOMs yet. Create the product's part codes in Item Master, then its BOM here." />
    </>
  );
}
