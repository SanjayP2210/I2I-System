import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PARTY_TYPES } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Party } from '@/lib/types';
import { blankToNull, FormPage, useSave } from '@/components/form';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

/** Same rule as the API (apps/api masters GSTIN_RE). */
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const schema = z.object({
  code: z.string().trim().min(1, 'Code is required').max(30),
  name: z.string().trim().min(1, 'Name is required').max(200),
  type: z.enum(PARTY_TYPES),
  gstin: z.string().trim().toUpperCase().refine((v) => !v || GSTIN_RE.test(v), 'GSTIN must be 15 characters, e.g. 27ABCDE1234F1Z5'),
  pan: z.string().trim().toUpperCase().refine((v) => !v || PAN_RE.test(v), 'PAN must be 10 characters, e.g. ABCDE1234F'),
  city: z.string().trim(),
  state: z.string().trim(),
  phone: z.string().trim(),
  email: z.string().trim().refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email'),
  creditDays: z.coerce.number<string>().int('Whole days only').min(0, 'Cannot be negative'),
  isActive: z.boolean(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const empty: FormIn = { code: '', name: '', type: 'CUSTOMER', gstin: '', pan: '', city: '', state: '', phone: '', email: '', creditDays: '0', isActive: true };

export default function PartyForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'mst.party.create' : 'mst.party.edit');
  const record = useQuery({ queryKey: ['parties', id], queryFn: () => api<Party>(`/masters/parties/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'parties', path: '/masters/parties', id: isNew ? undefined : id, backTo: '/masters/parties' });

  const p = record.data;
  const { register, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    values: p ? {
      code: p.code, name: p.name, type: p.type, gstin: p.gstin ?? '', pan: p.pan ?? '', city: p.city ?? '', state: p.state ?? '',
      phone: p.phone ?? '', email: p.email ?? '', creditDays: String(p.creditDays), isActive: p.isActive,
    } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Party not found.</Alert>;

  const submit = handleSubmit((v) => save.mutate({ ...blankToNull(v), ...(p ? { rowVersion: p.rowVersion } : {}) }));

  return (
    <>
      <PageHeader title={isNew ? 'New party' : `${p?.name}`} description={isNew ? 'Customer or vendor' : `Party ${p?.code}`} />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/masters/parties" error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="code" error={errors.code?.message}><Input id="code" {...register('code')} /></Field>
          <Field label="Name" htmlFor="name" error={errors.name?.message}><Input id="name" {...register('name')} /></Field>
          <Field label="Type" htmlFor="type">
            <Select id="type" {...register('type')}>
              <option value="CUSTOMER">Customer</option>
              <option value="VENDOR">Vendor</option>
              <option value="BOTH">Customer &amp; vendor</option>
            </Select>
          </Field>
          <Field label="Credit days" htmlFor="creditDays" error={errors.creditDays?.message}>
            <Input id="creditDays" type="number" min={0} step={1} {...register('creditDays')} />
          </Field>
          <Field label="GSTIN" htmlFor="gstin" error={errors.gstin?.message}><Input id="gstin" className="font-mono uppercase" maxLength={15} {...register('gstin')} /></Field>
          <Field label="PAN" htmlFor="pan" error={errors.pan?.message}><Input id="pan" className="font-mono uppercase" maxLength={10} {...register('pan')} /></Field>
          <Field label="City" htmlFor="city"><Input id="city" {...register('city')} /></Field>
          <Field label="State" htmlFor="state"><Input id="state" {...register('state')} /></Field>
          <Field label="Phone" htmlFor="phone"><Input id="phone" type="tel" {...register('phone')} /></Field>
          <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" {...register('email')} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active (inactive parties cannot be used on new documents)</label>
        </fieldset>
      </FormPage>
    </>
  );
}
