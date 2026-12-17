import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONFIGURABLE_SERIES, ConfigurableSeries, DEDUCTOR_TYPE_CODES, DEDUCTOR_TYPES, DEFAULT_SERIES, GSP_PROVIDER_CODES, GSP_PROVIDERS, MESSAGE_PROVIDERS, providersFor, invalidSeriesPattern, longestDocNo } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { GspCredentialsView, TenantSettings } from '@/lib/types';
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
      <PageHeader title="Settings" description={`Company-wide rules for ${user?.tenantName}`} actions={<><Link to="/admin/settings/connections"><Button variant="secondary">Email and GSP connections</Button></Link><Link to="/admin/settings/print"><Button variant="secondary">Print layout</Button></Link></>} />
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
            <Field label="GRN over-receipt tolerance (%)" htmlFor="grnOverReceiptPct" hint="How much more than a PO line's quantity a GRN may receive, as a % of the line (0 to 100). 0: never more than ordered.">
              <Input id="grnOverReceiptPct" type="number" min={0} max={100} step="0.01" className="max-w-xs" {...register('grnOverReceiptPct', { valueAsNumber: true })} />
            </Field>
            <Field label="Default warranty (months)" htmlFor="defaultWarrantyMonths" hint="Warranty of a machine whose item names none, counted from the invoice date (0 to 240). 0: no warranty.">
              <Input id="defaultWarrantyMonths" type="number" min={0} max={240} step="1" className="max-w-xs" {...register('defaultWarrantyMonths', { valueAsNumber: true })} />
            </Field>
            <Field label="Vendor bill quantity tolerance (%)" htmlFor="billQtyTolerancePct" hint="Three-way match: how much more than the QC accepted quantity a vendor bill may charge for, as a % (0 to 100). 0: never more than accepted.">
              <Input id="billQtyTolerancePct" type="number" min={0} max={100} step="0.01" className="max-w-xs" {...register('billQtyTolerancePct', { valueAsNumber: true })} />
            </Field>
            <Field label="Vendor bill rate tolerance (%)" htmlFor="billRateTolerancePct" hint="Three-way match: how much above the PO rate a vendor bill's rate may be, as a % (0 to 100). 0: never above the PO rate.">
              <Input id="billRateTolerancePct" type="number" min={0} max={100} step="0.01" className="max-w-xs" {...register('billRateTolerancePct', { valueAsNumber: true })} />
            </Field>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">GST e-invoice and e-way bill (GSP)</h2>
            <p className="text-xs text-muted-foreground">
              Your company's own GSP account. When on, approving an invoice to a GST-registered customer queues its IRN (and its e-way bill, when the
              invoice has transport details) in the background: approval never waits for the GSP, and a failed call can be retried from the invoice.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="GSP provider" htmlFor="gspProvider">
                <Select id="gspProvider" {...register('gsp.provider')}>
                  <option value="">Choose…</option>
                  {GSP_PROVIDER_CODES.map((p) => <option key={p} value={p}>{GSP_PROVIDERS[p].name}</option>)}
                </Select>
              </Field>
              <Field label="GSP username" htmlFor="gspUsername"><Input id="gspUsername" autoComplete="off" {...register('gsp.username')} /></Field>
              <Field label="Attempts per call" htmlFor="gspMaxAttempts" hint="1 to 10; each retry waits longer than the last.">
                <Input id="gspMaxAttempts" type="number" min={1} max={10} {...register('gsp.maxAttempts', { valueAsNumber: true })} />
              </Field>
              <Field label="IRN cancel window (hours)" htmlFor="gspCancelHours" hint="The GST portal cancels an IRN only within this time after it was generated.">
                <Input id="gspCancelHours" type="number" min={1} max={72} {...register('gsp.irnCancelHours', { valueAsNumber: true })} />
              </Field>
            </div>
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-3">
              {(['emailProvider', 'smsProvider'] as const).map((k) => (
                <Field key={k} label={k === 'emailProvider' ? 'Email provider' : 'SMS provider'} htmlFor={k} hint="Test providers send nothing and are refused in production">
                  <Select id={k} {...register(`messaging.${k}`)}><option value="">None</option>{providersFor(k === 'emailProvider' ? 'EMAIL' : 'SMS').map((c) => <option key={c} value={c}>{MESSAGE_PROVIDERS[c].name}</option>)}</Select>
                </Field>
              ))}
              <Field label="Send emails from" htmlFor="emailFrom"><Input id="emailFrom" type="email" maxLength={200} {...register('messaging.emailFrom')} /></Field>
              <Field label="Sender name" htmlFor="emailFromName"><Input id="emailFromName" maxLength={100} {...register('messaging.emailFromName')} /></Field>
              <Field label="SMS sender id" htmlFor="smsSenderId"><Input id="smsSenderId" maxLength={11} {...register('messaging.smsSenderId')} /></Field>
              <Field label="Recipients per bulk message" htmlFor="bulkMaxRecipients" hint="1 to 10000"><Input id="bulkMaxRecipients" type="number" min={1} max={10000} {...register('messaging.bulkMaxRecipients', { valueAsNumber: true })} /></Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><Checkbox {...register('gsp.enabled')} /> Generate e-invoices through the GSP</label>
          </Card>
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">TDS return (Form 26Q)</h2>
            <p className="text-xs text-muted-foreground">The deductor as the return file carries it. Address lines are at most 25 characters. The state code is the two-digit code of the TDS return utility, not the GST code.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="TAN" htmlFor="tdsTan"><Input id="tdsTan" className="font-mono uppercase" maxLength={10} {...register('tdsReturn.tan')} /></Field>
              <Field label="PAN of the deductor" htmlFor="tdsPan"><Input id="tdsPan" className="font-mono uppercase" maxLength={10} {...register('tdsReturn.pan')} /></Field>
              <Field label="Deductor type" htmlFor="tdsType"><Select id="tdsType" {...register('tdsReturn.deductorType')}><option value="">—</option>{DEDUCTOR_TYPE_CODES.map((c) => <option key={c} value={c}>{DEDUCTOR_TYPES[c]}</option>)}</Select></Field>
              <Field label="Name (blank: the company name)" htmlFor="tdsName"><Input id="tdsName" maxLength={75} {...register('tdsReturn.name')} /></Field>
              <Field label="Branch or division" htmlFor="tdsBranch"><Input id="tdsBranch" maxLength={75} {...register('tdsReturn.branchDivision')} /></Field>
              <Field label="Address line 1" htmlFor="tdsA1"><Input id="tdsA1" maxLength={25} {...register('tdsReturn.address1')} /></Field>
              <Field label="Address line 2" htmlFor="tdsA2"><Input id="tdsA2" maxLength={25} {...register('tdsReturn.address2')} /></Field>
              <Field label="Address line 3" htmlFor="tdsA3"><Input id="tdsA3" maxLength={25} {...register('tdsReturn.address3')} /></Field>
              <Field label="Address line 4" htmlFor="tdsA4"><Input id="tdsA4" maxLength={25} {...register('tdsReturn.address4')} /></Field>
              <Field label="Town or city" htmlFor="tdsCity"><Input id="tdsCity" maxLength={25} {...register('tdsReturn.city')} /></Field>
              <Field label="State code" htmlFor="tdsState"><Input id="tdsState" maxLength={2} {...register('tdsReturn.stateCode')} /></Field>
              <Field label="PIN code" htmlFor="tdsPin"><Input id="tdsPin" maxLength={6} {...register('tdsReturn.pin')} /></Field>
              <Field label="Email" htmlFor="tdsEmail"><Input id="tdsEmail" type="email" maxLength={200} {...register('tdsReturn.email')} /></Field>
              <Field label="STD code" htmlFor="tdsStd"><Input id="tdsStd" maxLength={6} {...register('tdsReturn.stdCode')} /></Field>
              <Field label="Telephone" htmlFor="tdsPhone"><Input id="tdsPhone" maxLength={15} {...register('tdsReturn.phone')} /></Field>
              <Field label="Person responsible for deduction" htmlFor="tdsPerson"><Input id="tdsPerson" maxLength={75} {...register('tdsReturn.personName')} /></Field>
              <Field label="Designation" htmlFor="tdsDesig"><Input id="tdsDesig" maxLength={75} {...register('tdsReturn.personDesignation')} /></Field>
              <Field label="PAN of that person" htmlFor="tdsPersonPan"><Input id="tdsPersonPan" className="font-mono uppercase" maxLength={10} {...register('tdsReturn.personPan')} /></Field>
              <Field label="Mobile of that person" htmlFor="tdsMobile"><Input id="tdsMobile" maxLength={15} {...register('tdsReturn.personMobile')} /></Field>
            </div>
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
      <GspCredentialsCard canEdit={canEdit} />
    </>
  );
}

/**
 * GSP password and API keys (01 #10): saved on their own, stored encrypted on the server and never shown again; the
 * page only shows whether each is set. A blank box keeps the stored value.
 */
function GspCredentialsCard({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ['settings', 'gsp-credentials'], queryFn: () => api<GspCredentialsView>('/settings/gsp-credentials') });
  const [form, setForm] = useState({ password: '', clientId: '', clientSecret: '' });
  const save = useMutation({
    mutationFn: () => api<GspCredentialsView>('/settings/gsp-credentials', { method: 'PUT', json: { rowVersion: view.data?.rowVersion ?? 0, ...form } }),
    onSuccess: (v) => { qc.setQueryData(['settings', 'gsp-credentials'], v); setForm({ password: '', clientId: '', clientSecret: '' }); },
  });
  const v = view.data;
  const state = (set?: boolean) => (set ? 'Saved (hidden)' : 'Not set');
  return (
    <Card className="mt-4 max-w-3xl space-y-4">
      <h2 className="text-sm font-semibold">GSP credentials</h2>
      <p className="text-xs text-muted-foreground">Stored encrypted. They are never shown again, written to a log or to the audit trail; leave a box blank to keep what is saved.</p>
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }} autoComplete="off">
        <Field label="GSP password" htmlFor="gspPassword" hint={state(v?.hasPassword)}><Input id="gspPassword" type="password" autoComplete="new-password" disabled={!canEdit} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <Field label="Client ID" htmlFor="gspClientId" hint={state(v?.hasClientId)}><Input id="gspClientId" type="password" autoComplete="off" disabled={!canEdit} value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} /></Field>
        <Field label="Client secret" htmlFor="gspClientSecret" hint={state(v?.hasClientSecret)}><Input id="gspClientSecret" type="password" autoComplete="off" disabled={!canEdit} value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} /></Field>
        <div className="sm:col-span-3 space-y-2">
          <SaveError error={save.error} />
          {save.isSuccess && <Alert tone="success">GSP credentials saved.</Alert>}
          {canEdit && <Button type="submit" disabled={save.isPending || !(form.password || form.clientId || form.clientSecret)}>{save.isPending ? 'Saving…' : 'Save credentials'}</Button>}
        </div>
      </form>
    </Card>
  );
}
