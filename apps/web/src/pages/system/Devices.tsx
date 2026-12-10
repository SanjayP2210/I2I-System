import { createColumnHelper } from '@tanstack/react-table';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DEVICE_STATUS_LABELS, DEVICE_STATUSES } from '@erp/shared';
import { formatDateTime } from '@/lib/format';
import { Device } from '@/lib/types';
import { DataTable, SearchBox, useServerList } from '@/components/DataTable';
import { Badge, PageHeader, Select } from '@/components/ui';

export const DeviceBadge = ({ status }: { status: Device['status'] }) =>
  <Badge tone={status === 'APPROVED' ? 'success' : status === 'BLOCKED' ? 'danger' : 'warning'}>{DEVICE_STATUS_LABELS[status]}</Badge>;

const col = createColumnHelper<Device>();
const columns = [
  col.accessor('name', { header: 'Device', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('user.fullName', { header: 'User', cell: (c) => <span>{c.getValue()} <span className="text-xs text-muted-foreground">{c.row.original.user.username}</span></span> }),
  col.accessor('status', { header: 'Status', cell: (c) => <DeviceBadge status={c.getValue()} /> }),
  col.accessor('lastSeenAt', { header: 'Last used', cell: (c) => formatDateTime(c.getValue()) }),
  col.accessor('createdAt', { header: 'First seen', cell: (c) => formatDateTime(c.getValue()) }),
];

/** /admin/devices: the devices users sign in from; approve, block and rename (Registered Devices). */
export default function Devices() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const list = useServerList<Device>('devices', `/devices${status ? `?status=${status}` : ''}`);
  return (
    <>
      <PageHeader
        title="Registered Devices"
        description="Devices people sign in from. When Settings asks for new devices to be approved, a sign-in from a new device waits here until an administrator approves it. A blocked device is signed out at once."
      />
      <div className="mb-3 flex flex-wrap gap-3">
        <Select aria-label="Status" value={status} onChange={(e) => { const p = new URLSearchParams(params); e.target.value ? p.set('status', e.target.value) : p.delete('status'); p.delete('page'); setParams(p, { replace: true }); }}>
          <option value="">All statuses</option>
          {DEVICE_STATUSES.map((s) => <option key={s} value={s}>{DEVICE_STATUS_LABELS[s]}</option>)}
        </Select>
        <SearchBox value={list.q} onChange={list.setSearch} placeholder="Search device or user" />
      </div>
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(d) => navigate(`/admin/devices/${d.id}`)} />
    </>
  );
}
