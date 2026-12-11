import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BRANCH_CODE_RE } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Branch } from '@/lib/types';
import { blankToNull, FormPage, useSave } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { GSTIN_RE } from '../masters/PartyForm';

const schema = z.object({
  code: z.string().trim().toUpperCase().regex(BRANCH_CODE_RE, '1 to 10 capital letters, digits or "-"'),
  name: z.string().trim().min(1, 'Name is required').max(100),
  gstin: z.string().trim().toUpperCase().refine((v) => !v || GSTIN_RE.test(v), 'GSTIN must be 15 characters, e.g. 27ABCDE1234F1Z5'),
  stateId: z.string().nullable(),
  address: z.string().trim().max(300),
  godownDefaultId: z.string().nullable(),
  isActive: z.boolean(),
});
type FormValues = z.input<typeof schema>;
const empty: FormValues = { code: '', name: '', gstin: '', stateId: null, address: '', godownDefaultId: null, isActive: true };

export default function BranchForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'sys.branch.create' : 'sys.branch.edit');
  const record = useQuery({ queryKey: ['branches', id], queryFn: () => api<Branch>(`/branches/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'branches', path: '/branches', id: isNew ? undefined : id, backTo: '/admin/branches' });
  const b = record.data;
  const { register, control, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    values: b ? { code: b.code, name: b.name, gstin: b.gstin ?? '', stateId: b.stateId, address: b.address ?? '', godownDefaultId: b.godownDefaultId ?? null, isActive: b.isActive } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Branch not found.</Alert>;

  const submit = handleSubmit((v) => save.mutate({ ...blankToNull(v), ...(b ? { rowVersion: b.rowVersion } : {}) }));

  return (
    <>
      <PageHeader title={isNew ? 'New branch' : b!.name} description={isNew ? 'You can work in a branch you create straight away' : `Branch ${b!.code}`} />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/admin/branches" error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="code" error={errors.code?.message} hint={isNew ? 'Short, e.g. HO or PUNE. It cannot be changed later.' : 'Codes cannot be changed'}>
            <Input id="code" className="uppercase" disabled={!isNew} {...register('code')} />
          </Field>
          <Field label="Name" htmlFor="name" error={errors.name?.message}><Input id="name" {...register('name')} /></Field>
          <Field label="GSTIN" htmlFor="gstin" error={errors.gstin?.message}><Input id="gstin" className="uppercase" maxLength={15} {...register('gstin')} /></Field>
          <Field label="State" htmlFor="stateId" hint="Taken from the GSTIN when left empty; must match it">
            <Controller control={control} name="stateId" render={({ field }) => (
              <RefSelect id="stateId" endpoint="/masters/states" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="From the GSTIN"
                current={b?.state ?? null} label={(x: { name: string; gstStateCode: string | null }) => `${x.name}${x.gstStateCode ? ` (${x.gstStateCode})` : ''}`} />
            )} />
          </Field>
          {!isNew && (
            <Field label="Main godown" htmlFor="godownDefaultId" hint="Challan and invoice lines take their goods from it unless another godown is chosen; empty: the first godown by code">
              <Controller control={control} name="godownDefaultId" render={({ field }) => (
                <RefSelect id="godownDefaultId" endpoint="/masters/godowns" filter={{ branchId: id }} value={field.value} onChange={field.onChange} allowEmpty emptyLabel="First godown by code"
                  current={b?.godownDefault ?? null} label={(g: { code: string; name: string }) => `${g.code} · ${g.name}`} />
              )} />
            </Field>
          )}
          <Field label="Address" htmlFor="address" className="sm:col-span-2"><Textarea id="address" rows={3} {...register('address')} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active (nobody works in an inactive branch; the company keeps at least one)</label>
        </fieldset>
      </FormPage>
    </>
  );
}
