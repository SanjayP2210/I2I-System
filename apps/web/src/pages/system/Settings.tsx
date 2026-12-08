import { useForm } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { TenantSettings } from '@/lib/types';
import { Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

export default function Settings() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = can(user, 'sys.settings.edit');
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<TenantSettings>('/settings') });
  const save = useMutation({
    mutationFn: (s: TenantSettings) => api<TenantSettings>('/settings', { method: 'PUT', json: s }),
    onSuccess: (s) => qc.setQueryData(['settings'], s),
  });
  const { register, handleSubmit, formState: { isDirty } } = useForm<TenantSettings>({ values: settings.data });

  if (settings.isLoading) return <Loading />;
  if (settings.error) return <Alert>{errorText(settings.error)}</Alert>;

  return (
    <>
      <PageHeader title="Settings" description={`Company-wide rules for ${user?.tenantName}`} />
      <form onSubmit={handleSubmit((v) => save.mutate(v))} className="max-w-3xl space-y-4" noValidate>
        {save.error && <Alert>{errorText(save.error)}</Alert>}
        {save.isSuccess && !isDirty && <Alert tone="success">Settings saved.</Alert>}
        <fieldset disabled={!canEdit} className="space-y-4">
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
        </fieldset>
        {canEdit && <Button type="submit" disabled={save.isPending || !isDirty}>{save.isPending ? 'Saving…' : 'Save settings'}</Button>}
      </form>
    </>
  );
}
