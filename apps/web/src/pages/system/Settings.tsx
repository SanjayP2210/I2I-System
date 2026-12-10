import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONFIGURABLE_SERIES, ConfigurableSeries, DEFAULT_SERIES, invalidSeriesPattern, longestDocNo } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { TenantSettings } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

const SERIES = Object.keys(CONFIGURABLE_SERIES) as ConfigurableSeries[];

export default function Settings() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = can(user, 'sys.setting.edit');
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<TenantSettings>('/settings') });
  const save = useMutation({
    mutationFn: (s: TenantSettings) => api<TenantSettings>('/settings', { method: 'PUT', json: s }),
    onSuccess: (s) => qc.setQueryData(['settings'], s),
  });
  const { register, handleSubmit, watch, formState: { isDirty } } = useForm<TenantSettings>({ values: settings.data });
  const tenantCode = user?.tenantCode ?? '';
  const patterns = watch('numberPatterns') ?? {};
  // Same rules as the server (packages/shared): checked as the user types; blank means the default.
  const patternError = (t: ConfigurableSeries) => (patterns[t]?.trim() ? invalidSeriesPattern(t, patterns[t]!, tenantCode) : null);
  const badPatterns = SERIES.some((t) => patternError(t));

  if (settings.isLoading) return <Loading />;
  if (settings.error) return <Alert>{errorText(settings.error)}</Alert>;

  return (
    <>
      <PageHeader title="Settings" description={`Company-wide rules for ${user?.tenantName}`} />
      <form onSubmit={handleSubmit((v) => { if (!badPatterns) save.mutate({ ...v, rowVersion: settings.data!.rowVersion }); })} className="max-w-3xl space-y-4" noValidate>
        <SaveError error={save.error} />
        {save.isSuccess && !isDirty && <Alert tone="success">Settings saved.</Alert>}
        <fieldset disabled={!canEdit} className="space-y-4">
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Security</h2>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" {...register('deviceApprovalRequired')} />
              <span>
                Approve new devices
                <span className="block text-xs text-muted-foreground">When on, a user signing in from a device they have not used before waits until an administrator approves it in Registered Devices. Administrators, and the first sign-in of the company, are never held.</span>
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Shortest password" htmlFor="passwordMinLength" hint="8 to 64 characters. Passwords may not contain the username or be a common password.">
                <Input id="passwordMinLength" type="number" min={8} max={64} {...register('passwordMinLength', { valueAsNumber: true })} />
              </Field>
              <Field label="Failed sign-ins before a lock" htmlFor="loginMaxFailures" hint="3 to 20 in a row. The lock is recorded in the Audit Log.">
                <Input id="loginMaxFailures" type="number" min={3} max={20} {...register('loginMaxFailures', { valueAsNumber: true })} />
              </Field>
              <Field label="Lock length (minutes)" htmlFor="loginLockMinutes" hint="1 to 1440. A password reset by an administrator unlocks at once.">
                <Input id="loginLockMinutes" type="number" min={1} max={1440} {...register('loginLockMinutes', { valueAsNumber: true })} />
              </Field>
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Masters</h2>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" {...register('masterApprovalRequired')} />
              <span>
                Approve new and changed masters
                <span className="block text-xs text-muted-foreground">When on, a new or changed party, item or ledger waits until another user approves it (Pending Approvals), and only approved masters can be used on documents. When off, masters are approved as they are saved.</span>
              </span>
            </label>
            <Field label="Part code rule" htmlFor="partCodePattern" hint="For new items saved without a code. {G} item group, {T} item type, {YY} or {YYYY} year, {MM} month, {N:4} serial (at the end). Blank: codes are typed by hand.">
              <Input id="partCodePattern" maxLength={40} className="font-mono" {...register('partCodePattern')} />
            </Field>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Sales and dispatch</h2>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox className="mt-0.5" {...register('challanRequiredBeforeInvoice')} />
              <span>
                Delivery challan required before invoice
                <span className="block text-xs text-muted-foreground">When on, an invoice can only be made from a dispatch challan. When off, an invoice can be made straight from a cleared order.</span>
              </span>
            </label>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Stores</h2>
            <Field label="Stock valuation method" htmlFor="stockValuation" hint="Used for stock value and cost of goods. Change it only at the start of a financial year.">
              <Select id="stockValuation" className="max-w-xs" {...register('stockValuation')}>
                <option value="WEIGHTED_AVG">Weighted average</option>
                <option value="FIFO">FIFO (first in, first out)</option>
              </Select>
            </Field>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">GST e-invoice and e-way bill (GSP)</h2>
            <p className="text-xs text-muted-foreground">
              Your company's own GSP account (ClearTax, Masters India or similar). The GSP password and API keys will be entered here once the
              integration is built; they will be stored encrypted and never shown again.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="GSP provider" htmlFor="gspProvider"><Input id="gspProvider" {...register('gsp.provider')} /></Field>
              <Field label="GSP username" htmlFor="gspUsername"><Input id="gspUsername" autoComplete="off" {...register('gsp.username')} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox {...register('gsp.enabled')} /> Enabled</label>
          </Card>
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Document numbering</h2>
            <p className="text-xs text-muted-foreground">
              Patterns for invoices and gate passes. Use {'{T}'} for the company code, {'{FY}'} for the financial year and {'{N:4}'} for the running number with 4 digits.
              Leave a box blank to use the default. Numbers restart every financial year; an invoice number may have at most 16 characters (GST).
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {SERIES.map((t) => {
                const err = patternError(t);
                const pattern = patterns[t]?.trim() || DEFAULT_SERIES[t];
                return (
                  <Field key={t} label={CONFIGURABLE_SERIES[t]} htmlFor={`series-${t}`} error={err ?? undefined}
                    hint={err ? undefined : `Example: ${longestDocNo(pattern, tenantCode)}`}>
                    <Input id={`series-${t}`} className="font-mono" placeholder={DEFAULT_SERIES[t]} autoComplete="off" {...register(`numberPatterns.${t}`)} />
                  </Field>
                );
              })}
            </div>
          </Card>
        </fieldset>
        {canEdit && <Button type="submit" disabled={save.isPending || !isDirty || badPatterns}>{save.isPending ? 'Saving…' : 'Save settings'}</Button>}
      </form>
    </>
  );
}
