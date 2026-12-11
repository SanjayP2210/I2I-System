import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Truck } from 'lucide-react';
import { createColumnHelper } from '@tanstack/react-table';
import { CHALLAN_STATUS_LABEL, CHALLAN_STATUSES, CHALLAN_TYPE_CODES, CHALLAN_TYPES } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Challan, ChallanEligibleOrder, ChallanRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { SaveError } from '@/components/form';
import { Button, Card, PageHeader } from '@/components/ui';
import { ChallanStatusBadge, challanTypeName } from './dispatchUi';

const STATUS: FilterDef = { key: 'status', label: 'Status', options: CHALLAN_STATUSES.map((s) => [s, CHALLAN_STATUS_LABEL[s]] as const) };
const TYPE: FilterDef = { key: 'challanType', label: 'Type', options: CHALLAN_TYPE_CODES.map((t) => [t, CHALLAN_TYPES[t]] as const) };
const col = createColumnHelper<ChallanRow>();
const columns = [
  col.accessor('docNo', { header: 'Challan no', cell: (c) => <span className="font-mono text-xs">{c.getValue() ?? 'Not issued'}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor('challanType', { header: 'Type', cell: (c) => challanTypeName(c.getValue()) }),
  col.accessor((r) => r.order?.docNo ?? '—', { id: 'order', header: 'Order', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Party', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('vehicleNo', { header: 'Vehicle', cell: (c) => c.getValue() ?? '—' }),
  col.accessor('totalQty', { header: 'Qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
  col.accessor('totalValue', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
  col.accessor((r) => r.invoices[0]?.docNo ?? (r.invoices.length ? 'Draft' : '—'), { id: 'invoice', header: 'Invoice', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('status', { header: 'Status', cell: (c) => <ChallanStatusBadge status={c.getValue()} /> }),
];

/**
 * /dispatch/challans: Dispatch Challan list (08, 10). Orders released by Invoice Clearance with goods left to send
 * show above the list, each with Make challan: one click to a draft challan of everything left to dispatch.
 */
export default function ChallanList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const list = useServerList<ChallanRow>('challans', '/dispatch/challans', ['status', 'challanType']);
  const canCreate = can(user, 'dis.challan.create');
  const ready = useQuery({ queryKey: ['challans', 'eligible'], queryFn: () => api<ChallanEligibleOrder[]>('/dispatch/challans/eligible'), enabled: canCreate });
  const make = useMutation({
    mutationFn: (orderId: string) => api<Challan>(`/dispatch/challans/from-order/${orderId}`, { method: 'POST' }),
    onSuccess: async (c) => { await qc.invalidateQueries({ queryKey: ['challans'] }); navigate(`/dispatch/challans/${c.id}`); },
  });
  return (
    <>
      <PageHeader title="Dispatch Challans" description="Goods sent against an order released for invoicing, or without a sale (sample, returnable, repair return); numbered when approved"
        actions={canCreate && <Link to="/dispatch/challans/new"><Button variant="secondary"><Plus className="h-4 w-4" /> Challan without an order</Button></Link>} />
      {canCreate && !!ready.data?.length && (
        <Card className="mb-4 space-y-2">
          <h2 className="text-sm font-semibold">Ready to dispatch</h2>
          <SaveError error={make.error} />
          <ul className="divide-y divide-border text-sm">
            {ready.data.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 py-2">
                <span><span className="font-mono text-xs">{o.docNo}</span> · {o.party.name}</span>
                <Button size="sm" disabled={make.isPending} onClick={() => make.mutate(o.id)} aria-label={`Make challan for ${o.docNo}`}><Truck className="h-4 w-4" /> Make challan</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <ListTools list={list} filters={[STATUS, TYPE]} savedFilters={false} searchPlaceholder="Search challan no, order no, party or vehicle" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/dispatch/challans/${r.id}`)}
        empty="No challans in this branch and year." />
    </>
  );
}
