import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { APPROVAL_DOC_TYPES } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { ApprovalRule } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

const amount = z.string().trim().regex(/^\d+(\.\d{1,2})?$/, 'An amount, at most 2 decimals');
const schema = z.object({
  docType: z.string().min(1, 'Choose a document'),
  step: z.coerce.number().int().min(1, 'From 1').max(20, 'At most 20'),
  minAmount: amount,
  maxAmount: z.union([z.literal(''), amount]),
  roleId: z.string('Choose a role').min(1, 'Choose a role'),
  isActive: z.boolean(),
}).refine((v) => v.maxAmount === '' || Number(v.maxAmount) >= Number(v.minAmount), { path: ['maxAmount'], message: 'Must not be below the lower amount' });
type FormValues = z.input<typeof schema>;
const empty: FormValues = { docType: '', step: 1, minAmount: '0', maxAmount: '', roleId: '', isActive: true };

/** /admin/approvals/:id: one step of a document type's approval, for an amount band. */
export default function ApprovalRuleForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'sys.approval_rule.create' : 'sys.approval_rule.edit');
  const record = useQuery({ queryKey: ['approval-rules', id], queryFn: () => api<ApprovalRule>(`/workflow/approval-rules/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'approval-rules', path: '/workflow/approval-rules', id: isNew ? undefined : id, backTo: '/admin/approvals' });
  const r = record.data;
  const { register, control, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    values: r ? { docType: r.docType, step: r.step, minAmount: r.minAmount, maxAmount: r.maxAmount ?? '', roleId: r.roleId, isActive: r.isActive } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Approval rule not found.</Alert>;

  const submit = handleSubmit((v) => save.mutate({
    docType: v.docType, step: Number(v.step), minAmount: Number(v.minAmount), maxAmount: v.maxAmount === '' ? null : Number(v.maxAmount),
    roleId: v.roleId, isActive: v.isActive, ...(r ? { rowVersion: r.rowVersion } : {}),
  }));

  return (
    <>
      <PageHeader title={isNew ? 'New approval rule' : `${r!.docTypeLabel}: step ${r!.step}`} description="The role that approves this step of the document, for amounts in the band" />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/admin/approvals" error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Document" htmlFor="docType" error={errors.docType?.message}>
            <Select id="docType" {...register('docType')}>
              <option value="">Choose…</option>
              {APPROVAL_DOC_TYPES.map((d) => <option key={d.key} value={d.key}>{d.module}: {d.label}</option>)}
            </Select>
          </Field>
          <Field label="Step" htmlFor="step" error={errors.step?.message} hint="1 approves first; a higher step takes amounts above the previous approver's limit">
            <Input id="step" type="number" min={1} max={20} {...register('step')} />
          </Field>
          <Field label="From amount" htmlFor="minAmount" error={errors.minAmount?.message}><Input id="minAmount" inputMode="decimal" {...register('minAmount')} /></Field>
          <Field label="To amount" htmlFor="maxAmount" error={errors.maxAmount?.message} hint="Leave empty for no upper limit; bands of one step must not overlap">
            <Input id="maxAmount" inputMode="decimal" {...register('maxAmount')} />
          </Field>
          <Field label="Approver role" htmlFor="roleId" error={errors.roleId?.message} hint="The role needs the document's Approve right in Role Master; its approval limit is set there">
            <Controller control={control} name="roleId" render={({ field }) => (
              <RefSelect id="roleId" endpoint="/roles" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="Choose…"
                current={r?.role ?? null} label={(x: { name: string }) => x.name} />
            )} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active</label>
        </fieldset>
      </FormPage>
    </>
  );
}
