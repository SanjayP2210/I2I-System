import { FormEvent, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { DEVICE_STATUS_LABELS } from '@erp/shared';
import { api, tokenStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fyLabel } from '@/lib/workContext';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { Device, Page } from '@/lib/types';

/** The user's own registered devices. */
function MyDevices() {
  const devices = useQuery({ queryKey: ['devices', 'mine'], queryFn: () => api<Page<Device>>('/auth/devices') });
  const items = devices.data?.items ?? [];
  return (
    <Card className="space-y-3">
      <h2 className="text-sm font-semibold">My devices</h2>
      {!items.length && <p className="text-sm text-muted-foreground">{devices.isLoading ? 'Loading…' : 'No devices registered yet.'}</p>}
      <ul className="divide-y text-sm">
        {items.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><span className="font-medium">{d.name}</span> <span className="text-xs text-muted-foreground">last used {formatDateTime(d.lastSeenAt)}</span></span>
            <Badge tone={d.status === 'APPROVED' ? 'success' : d.status === 'BLOCKED' ? 'danger' : 'warning'}>{DEVICE_STATUS_LABELS[d.status]}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Profile and password (07: /profile). Any signed-in user; changing the password signs out the user's other sessions. */
export default function Profile() {
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const change = useMutation({
    mutationFn: () => api('/auth/password', { method: 'POST', json: { currentPassword: current, newPassword: next, refreshToken: tokenStore.refresh() ?? undefined } }),
    onSuccess: () => { setCurrent(''); setNext(''); setAgain(''); },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setMismatch(next !== again);
    if (next === again) change.mutate();
  };
  if (!user) return null;
  return (
    <>
      <PageHeader title="Profile" description="Your account, password and devices" />
      <div className="max-w-3xl space-y-4">
        <Card className="grid gap-2 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Name</span><div className="font-medium">{user.fullName}</div></div>
          <div><span className="text-muted-foreground">Username</span><div className="font-medium">{user.username}</div></div>
          <div><span className="text-muted-foreground">Company</span><div className="font-medium">{user.tenantName} ({user.tenantCode})</div></div>
          <div><span className="text-muted-foreground">Working in</span><div className="font-medium">{user.context.branch?.name} · FY {user.context.fy ? fyLabel(user.context.fy.code) : ''}</div></div>
          <div className="sm:col-span-2"><span className="text-muted-foreground">Branches</span><div>{user.branches.map((b) => `${b.name} (${b.code})`).join(', ')}</div></div>
        </Card>
        <form onSubmit={submit} noValidate>
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Change password</h2>
            <SaveError error={change.error} />
            {change.isSuccess && <Alert tone="success">Password changed. Your other sessions have been signed out.</Alert>}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Current password" htmlFor="current"><Input id="current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
              <Field label="New password" htmlFor="next" hint="At least 8 characters"><Input id="next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
              <Field label="New password again" htmlFor="again" error={mismatch ? 'Does not match' : undefined}><Input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
            </div>
            <Button type="submit" disabled={change.isPending || !current || next.length < 8}>{change.isPending ? 'Saving…' : 'Change password'}</Button>
          </Card>
        </form>
        <MyDevices />
      </div>
    </>
  );
}
