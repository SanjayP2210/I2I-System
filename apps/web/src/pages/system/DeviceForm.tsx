import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import { Device } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader } from '@/components/ui';
import { DeviceBadge } from './Devices';

/** /admin/devices/:id: rename, approve or block one device. Every decision is audited. */
export default function DeviceForm() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const record = useQuery({ queryKey: ['devices', id], queryFn: () => api<Device>(`/devices/${id}`) });
  const d = record.data;
  const [name, setName] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: 'rename' | 'approve' | 'block') => (a === 'rename'
      ? api(`/devices/${id}`, { method: 'PUT', json: { name: name ?? d!.name, rowVersion: d!.rowVersion } })
      : api(`/devices/${id}/${a}`, { method: 'POST', json: { rowVersion: d!.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } })),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['devices'], refetchType: 'all' }); navigate('/admin/devices'); },
  });

  if (record.isLoading) return <Loading />;
  if (record.error || !d) return <Alert>Device not found.</Alert>;
  const own = d.userId === user?.userId;

  return (
    <>
      <PageHeader title={d.name} description={`${d.user.fullName} (${d.user.username})`} />
      <div className="max-w-3xl space-y-4">
        <SaveError error={act.error} />
        <Card className="grid gap-2 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Status</span><div><DeviceBadge status={d.status} /></div></div>
          <div><span className="text-muted-foreground">Last used</span><div>{formatDateTime(d.lastSeenAt)}</div></div>
          <div className="sm:col-span-2"><span className="text-muted-foreground">Browser</span><div className="break-all text-xs">{d.userAgent ?? '—'}</div></div>
        </Card>
        {can(user, 'sys.device.edit') && (
          <Card className="flex flex-wrap items-end gap-3">
            <Field label="Name" htmlFor="name" className="grow"><Input id="name" maxLength={100} value={name ?? d.name} onChange={(e) => setName(e.target.value)} /></Field>
            <Button variant="secondary" disabled={act.isPending || !(name ?? d.name).trim()} onClick={() => act.mutate('rename')}>Rename</Button>
          </Card>
        )}
        {can(user, 'sys.device.approve') && (
          <Card className="space-y-3">
            <Field label="Reason (kept in the audit log)" htmlFor="reason"><Input id="reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="flex gap-2">
              {d.status !== 'APPROVED' && <Button disabled={act.isPending} onClick={() => act.mutate('approve')}>Approve</Button>}
              {d.status !== 'BLOCKED' && !own && <Button variant="destructive" disabled={act.isPending} onClick={() => act.mutate('block')}>Block</Button>}
            </div>
            {own && <p className="text-xs text-muted-foreground">This is your own device: another administrator must block it.</p>}
          </Card>
        )}
        <Button variant="secondary" onClick={() => navigate('/admin/devices')}>Back</Button>
      </div>
    </>
  );
}
