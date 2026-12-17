import { ReactNode, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_GSP_PATHS, GSP_PROVIDER_CODES, GSP_PROVIDERS, gspAddressRefusal, MESSAGE_PROVIDERS, ProviderState, providersFor, SMTP_PORTS } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import type { TenantSettings } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

type States = Record<'email' | 'sms' | 'gsp', ProviderState>;
const BADGE = { NOT_CONFIGURED: ['danger', 'Not configured'], TEST: ['warning', 'Test provider'], READY: ['success', 'Ready'] } as const;
const StateLine = ({ s }: { s?: ProviderState }) => (s ? <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={BADGE[s.state][0]}>{BADGE[s.state][1]}</Badge>{s.message}</p> : null);

/**
 * /admin/settings/connections (6c): the outside services. Provider choice, the mail server and the GSP's addresses, the SMTP
 * password (stored encrypted, never shown), whether each is configured, and a button that tests the saved connection.
 */
export default function Connections() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const editable = can(user, 'sys.setting.edit');
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<TenantSettings>('/settings') });
  const states = useQuery({ queryKey: ['connections'], queryFn: () => api<States>('/settings/connections') });
  const [mail, setMail] = useState<TenantSettings['messaging'] | null>(null);
  const [gsp, setGsp] = useState<TenantSettings['gsp'] | null>(null);
  useEffect(() => { if (settings.data) { setMail(settings.data.messaging); setGsp(settings.data.gsp); } }, [settings.data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['connections'] });
  const save = useMutation({
    mutationFn: (part: 'messaging' | 'gsp') => api<TenantSettings>('/settings', { method: 'PUT', json: { [part]: part === 'messaging' ? mail : gsp, rowVersion: settings.data!.rowVersion } }),
    onSuccess: async (s) => { qc.setQueryData(['settings'], s); await refresh(); },
  });
  if (settings.isLoading || !mail || !gsp) return settings.error ? <Alert>{errorText(settings.error)}</Alert> : <Loading />;
  const address = gsp.provider === 'HTTP' ? gspAddressRefusal(gsp) : null;
  const m = (p: Partial<typeof mail>) => setMail({ ...mail, ...p });
  const g = (p: Partial<typeof gsp>) => setGsp({ ...gsp, ...p });
  const form = (part: 'messaging' | 'gsp', children: ReactNode, blocked = false) => (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(part); }}>
      <fieldset disabled={!editable} className="grid gap-4 sm:grid-cols-2">{children}</fieldset>
      {save.variables === part && <SaveError error={save.error} />}
      {editable && <Button type="submit" disabled={save.isPending || blocked}>{save.isPending && save.variables === part ? 'Saving…' : 'Save'}</Button>}
    </form>
  );
  return (
    <>
      <PageHeader title="Email and GSP connections" description="The services the ERP sends through. Until one is configured, nothing is sent by it." actions={<Link to="/admin/settings"><Button variant="ghost">Back to Settings</Button></Link>} />
      <div className="max-w-3xl space-y-4">
        {states.error && <Alert>{errorText(states.error)}</Alert>}
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold">Email</h2>
          <StateLine s={states.data?.email} />
          {form('messaging', <>
            <Field label="Email provider" htmlFor="emailProvider"><Select id="emailProvider" value={mail.emailProvider} onChange={(e) => m({ emailProvider: e.target.value })}><option value="">None</option>{providersFor('EMAIL').map((c) => <option key={c} value={c}>{MESSAGE_PROVIDERS[c].name}</option>)}</Select></Field>
            <Field label="Send emails from" htmlFor="emailFrom"><Input id="emailFrom" type="email" maxLength={200} value={mail.emailFrom} onChange={(e) => m({ emailFrom: e.target.value })} /></Field>
            <Field label="Sender name" htmlFor="emailFromName"><Input id="emailFromName" maxLength={100} value={mail.emailFromName} onChange={(e) => m({ emailFromName: e.target.value })} /></Field>
            {mail.emailProvider === 'SMTP' && <>
              <Field label="Mail server" htmlFor="smtpHost" hint="For example mail.company.com"><Input id="smtpHost" maxLength={253} value={mail.smtpHost} onChange={(e) => m({ smtpHost: e.target.value.trim() })} /></Field>
              <Field label="Security" htmlFor="smtpSecurity" hint="Mail is never sent unencrypted"><Select id="smtpSecurity" value={mail.smtpSecurity} onChange={(e) => m(e.target.value === 'TLS' ? { smtpSecurity: 'TLS', smtpPort: 465 } : { smtpSecurity: 'STARTTLS', smtpPort: 587 })}><option value="STARTTLS">STARTTLS (usually port 587)</option><option value="TLS">TLS (usually port 465)</option></Select></Field>
              <Field label="Port" htmlFor="smtpPort"><Select id="smtpPort" value={mail.smtpPort} onChange={(e) => m({ smtpPort: Number(e.target.value) })}>{SMTP_PORTS.map((p) => <option key={p} value={p}>{p}</option>)}</Select></Field>
              <Field label="Username" htmlFor="smtpUsername" hint="Blank when the server asks for none"><Input id="smtpUsername" autoComplete="off" maxLength={200} value={mail.smtpUsername} onChange={(e) => m({ smtpUsername: e.target.value })} /></Field>
            </>}
          </>)}
          {mail.emailProvider === 'SMTP' && <SmtpPassword editable={editable} onSaved={refresh} />}
          {editable && <TestButton path="/settings/connections/email/test" what="email" onDone={refresh} />}
        </Card>
        <Card className="space-y-2"><h2 className="text-sm font-semibold">SMS</h2><StateLine s={states.data?.sms} /><p className="text-xs text-muted-foreground">No real SMS provider is built yet. The provider and sender id are on the Settings page.</p></Card>
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold">GSP for e-invoices and e-way bills</h2>
          <StateLine s={states.data?.gsp} />
          {form('gsp', <>
            <Field label="GSP provider" htmlFor="gspProvider"><Select id="gspProvider" value={gsp.provider} onChange={(e) => g({ provider: e.target.value })}><option value="">None</option>{GSP_PROVIDER_CODES.map((c) => <option key={c} value={c}>{GSP_PROVIDERS[c].name}</option>)}</Select></Field>
            <Field label="GSP username" htmlFor="gspUsername"><Input id="gspUsername" autoComplete="off" value={gsp.username} onChange={(e) => g({ username: e.target.value })} /></Field>
            {gsp.provider === 'HTTP' && <>
              <Field label="Web address" htmlFor="gspBaseUrl" className="sm:col-span-2" error={gsp.baseUrl && address ? address : undefined} hint="The https address in your GSP's documents. Use the sandbox address first"><Input id="gspBaseUrl" maxLength={300} placeholder="https://" value={gsp.baseUrl} onChange={(e) => g({ baseUrl: e.target.value })} /></Field>
              <Field label="Sign-in path" htmlFor="gspAuthPath" hint={`Blank: ${DEFAULT_GSP_PATHS.auth}`}><Input id="gspAuthPath" maxLength={200} value={gsp.authPath} onChange={(e) => g({ authPath: e.target.value })} /></Field>
              <Field label="Generate IRN path" htmlFor="gspGenPath" hint={`Blank: ${DEFAULT_GSP_PATHS.generate}`}><Input id="gspGenPath" maxLength={200} value={gsp.generatePath} onChange={(e) => g({ generatePath: e.target.value })} /></Field>
              <Field label="Cancel IRN path" htmlFor="gspCancelPath" hint={`Blank: ${DEFAULT_GSP_PATHS.cancel}`}><Input id="gspCancelPath" maxLength={200} value={gsp.cancelPath} onChange={(e) => g({ cancelPath: e.target.value })} /></Field>
              <Field label="Wait for an answer (seconds)" htmlFor="gspTimeout"><Input id="gspTimeout" type="number" min={5} max={120} value={gsp.timeoutSeconds} onChange={(e) => g({ timeoutSeconds: Number(e.target.value) })} /></Field>
            </>}
          </>, !!address && !!gsp.baseUrl)}
          <p className="text-xs text-muted-foreground">The GSP password, client ID and client secret are entered on the Settings page, under GSP credentials.</p>
          {editable && <TestButton path="/settings/connections/gsp/test" what="GSP" onDone={refresh} />}
        </Card>
      </div>
    </>
  );
}

/** Tests what is saved, not what is typed. Signs in only: no mail and no invoice is sent. */
function TestButton({ path, what, onDone }: { path: string; what: string; onDone: () => void }) {
  const test = useMutation({ mutationFn: () => api<{ ok: boolean; message: string }>(path, { method: 'POST' }), onSuccess: onDone });
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <Button type="button" variant="secondary" disabled={test.isPending} onClick={() => test.mutate()}>{test.isPending ? 'Testing…' : `Test ${what} connection`}</Button>
      {test.data && <Alert tone={test.data.ok ? 'success' : 'danger'}>{test.data.message}</Alert>}
      {test.error && <Alert>{errorText(test.error)}</Alert>}
    </div>
  );
}

function SmtpPassword({ editable, onSaved }: { editable: boolean; onSaved: () => void }) {
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ['settings', 'email-credentials'], queryFn: () => api<{ hasPassword: boolean; rowVersion: number }>('/settings/email-credentials') });
  const [password, setPassword] = useState('');
  const save = useMutation({
    mutationFn: () => api<{ hasPassword: boolean; rowVersion: number }>('/settings/email-credentials', { method: 'PUT', json: { password, rowVersion: view.data?.rowVersion ?? 0 } }),
    onSuccess: (v) => { qc.setQueryData(['settings', 'email-credentials'], v); setPassword(''); onSaved(); },
  });
  return (
    <form className="flex flex-wrap items-end gap-2 border-t border-border pt-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Password of the mail account" htmlFor="smtpPassword" hint={view.data?.hasPassword ? 'Saved (hidden)' : 'Not set'} className="min-w-72 flex-1"><Input id="smtpPassword" type="password" autoComplete="new-password" disabled={!editable} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      {editable && <Button type="submit" variant="secondary" disabled={!password || save.isPending}>Save password</Button>}
      <SaveError error={save.error} />
    </form>
  );
}
