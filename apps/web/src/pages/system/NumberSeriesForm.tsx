import { useForm } from 'react-hook-form';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { formatDocNo, invalidSeriesPattern, RESTART_RULES, RestartRule, withPadding } from '@erp/shared';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { NumberSeries, Page } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { Alert, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

interface FormValues { pattern: string; padding: number; restartRule: RestartRule; startNo: number }

/** The checks the server makes, so the preview can show a problem as the user types. */
function patternProblem(s: NumberSeries, v: FormValues): string | null {
  const n = (v.pattern.match(/\{N\}/g) ?? []).length;
  if (n !== 1 || /\{N:/.test(v.pattern)) return 'Put the running number in the pattern once, as {N}; set its width in Padding';
  return invalidSeriesPattern(s.docType, withPadding(v.pattern, Number(v.padding)), s.tenantCode, s.branchCodes.reduce((m, c) => (c.length > m.length ? c : m), ''), v.restartRule);
}

/** /admin/numbering/:id, or /admin/numbering/new?docType=&fyCode=&branchId= for a series not used yet. */
export default function NumberSeriesForm() {
  const { id = 'new' } = useParams();
  const [params] = useSearchParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'sys.numbering.create' : 'sys.numbering.edit');
  const record = useQuery({
    queryKey: ['number-series', id, params.toString()],
    queryFn: async () => (isNew
      ? (await api<Page<NumberSeries>>('/numbering/series' + qs({ docType: params.get('docType'), fyCode: params.get('fyCode'), branchId: params.get('branchId') }))).items[0]
      : api<NumberSeries>(`/numbering/series/${id}`)),
  });
  const save = useSave<object>({ key: 'number-series', path: '/numbering/series', id: isNew ? undefined : id, backTo: '/admin/numbering' });
  const s = record.data;
  const { register, handleSubmit, watch } = useForm<FormValues>({
    values: s ? { pattern: s.prefix, padding: s.padding, restartRule: s.restartRule, startNo: s.nextNo } : undefined,
  });

  if (record.isLoading) return <Loading />;
  if (record.error || !s) return <Alert>Series not found.</Alert>;

  const v = watch();
  const problem = v.pattern !== undefined ? patternProblem(s, v) : null;
  const preview = !problem && v.pattern !== undefined
    ? formatDocNo(withPadding(v.pattern, Number(v.padding)), { tenant: s.tenantCode, branch: s.branchCodes[0], fy: s.fyCode, no: s.locked ? s.nextNo : Number(v.startNo) || 1 })
    : null;
  const submit = handleSubmit((f) => save.mutate({
    pattern: f.pattern, padding: Number(f.padding), restartRule: f.restartRule,
    ...(s.locked ? {} : { startNo: Number(f.startNo) }),
    ...(isNew ? { docType: s.docType, fyCode: s.fyCode, branchId: s.branchId } : { rowVersion: s.rowVersion }),
  }));
  const where = s.scope === 'GSTIN' ? `GSTIN ${s.gstin} (branches ${s.branchCodes.join(', ')})` : `branch ${s.branchCodes[0]}`;

  return (
    <>
      <PageHeader title={`${s.label} series`} description={`${s.docType}, ${where}, financial year ${s.fyCode}`} />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave && !problem} backTo="/admin/numbering" error={save.error}>
        {s.scope === 'GSTIN' && <Alert tone="info">Invoice numbers run in one series per GSTIN, as GST requires: every branch on {s.gstin} issues from this series, so the pattern cannot contain the branch code {'{B}'}.</Alert>}
        {s.locked && <Alert tone="info">This series has issued {s.issued} number{s.issued === 1 ? '' : 's'} (last {s.lastNumber}). Its pattern, padding and next number are fixed for the year so numbering stays gap-free; set a new pattern on next year&apos;s series. The restart rule can still change.</Alert>}
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Pattern" htmlFor="pattern" className="sm:col-span-2" error={problem ?? undefined}
            hint="{T} company code, {B} branch code, {FY} financial year (e.g. 2627), {N} the running number. Letters, digits, / and - only.">
            <Input id="pattern" className="font-mono" disabled={s.locked} {...register('pattern')} />
          </Field>
          <Field label="Padding" htmlFor="padding" hint="Digits of the running number, e.g. 5 gives 00001">
            <Input id="padding" type="number" min={1} max={9} disabled={s.locked} {...register('padding')} />
          </Field>
          <Field label="Restarts at 1" htmlFor="restartRule" hint="Never: next year's series carries on from this one">
            <Select id="restartRule" {...register('restartRule')}>
              {Object.entries(RESTART_RULES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
          </Field>
          <Field label={s.locked ? 'Next number' : 'First number'} htmlFor="startNo" hint={s.locked ? 'Fixed: numbers have been issued' : 'e.g. to carry on from a previous system'}>
            <Input id="startNo" type="number" min={1} disabled={s.locked} {...register('startNo')} />
          </Field>
          <Field label="Next number will be" htmlFor="preview">
            <div id="preview" className="rounded-md border bg-muted px-3 py-2 font-mono text-sm" aria-live="polite">{preview ?? '—'}</div>
          </Field>
        </fieldset>
      </FormPage>
    </>
  );
}
