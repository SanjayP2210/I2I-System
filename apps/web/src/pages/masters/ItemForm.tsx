import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { Item } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { Alert, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';

/** Rates are numeric(18,4) (01_DECISIONS #29). */
const rate = z.coerce.number<string>().min(0, 'Cannot be negative').multipleOf(0.0001, 'At most 4 decimals');

const schema = z.object({
  code: z.string().trim().min(1, 'Code is required').max(30),
  name: z.string().trim().min(1, 'Name is required').max(200),
  uom: z.string().trim().min(1, 'UOM is required').max(10).toUpperCase(),
  hsn: z.string().trim().refine((v) => !v || /^[0-9]{4,8}$/.test(v), 'HSN/SAC is 4 to 8 digits'),
  gstRate: z.coerce.number<string>().min(0, 'Cannot be negative').max(100, 'At most 100'),
  salesRate: rate,
  purchaseRate: rate,
  isActive: z.boolean(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const empty: FormIn = { code: '', name: '', uom: 'NOS', hsn: '', gstRate: '18', salesRate: '0', purchaseRate: '0', isActive: true };

export default function ItemForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'mst.item.create' : 'mst.item.edit');
  const hideCost = isHidden(user, 'purchase_rate');
  const record = useQuery({ queryKey: ['items', id], queryFn: () => api<Item>(`/masters/items/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'items', path: '/masters/items', id: isNew ? undefined : id, backTo: '/masters/items' });

  const it = record.data;
  const { register, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    // A hidden purchase rate keeps its '0' placeholder (valid) and is never sent; the API ignores it for these roles anyway.
    resolver: zodResolver(schema),
    values: it ? {
      code: it.code, name: it.name, uom: it.uom, hsn: it.hsn ?? '', gstRate: it.gstRate, salesRate: it.salesRate,
      purchaseRate: it.purchaseRate ?? '0', isActive: it.isActive,
    } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Item not found.</Alert>;

  const submit = handleSubmit(({ purchaseRate, hsn, ...v }) => save.mutate({
    ...v,
    hsn: hsn || null,
    ...(hideCost ? {} : { purchaseRate }),
    ...(it ? { rowVersion: it.rowVersion } : {}),
  }));

  return (
    <>
      <PageHeader title={isNew ? 'New item' : `${it?.name}`} description={isNew ? 'Product, raw material or service' : `Item ${it?.code}`} />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/masters/items" error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="code" error={errors.code?.message}><Input id="code" {...register('code')} /></Field>
          <Field label="Name" htmlFor="name" error={errors.name?.message}><Input id="name" {...register('name')} /></Field>
          <Field label="Unit of measure" htmlFor="uom" error={errors.uom?.message} hint="e.g. NOS, KG, MTR, SET"><Input id="uom" className="uppercase" {...register('uom')} /></Field>
          <Field label="HSN / SAC" htmlFor="hsn" error={errors.hsn?.message}><Input id="hsn" inputMode="numeric" maxLength={8} {...register('hsn')} /></Field>
          <Field label="GST rate (%)" htmlFor="gstRate" error={errors.gstRate?.message}><Input id="gstRate" type="number" min={0} max={100} step="0.01" {...register('gstRate')} /></Field>
          <Field label="Sales rate (₹)" htmlFor="salesRate" error={errors.salesRate?.message}><Input id="salesRate" type="number" min={0} step="0.0001" {...register('salesRate')} /></Field>
          {!hideCost && (
            <Field label="Purchase rate (₹)" htmlFor="purchaseRate" error={errors.purchaseRate?.message}><Input id="purchaseRate" type="number" min={0} step="0.0001" {...register('purchaseRate')} /></Field>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active (inactive items cannot be used on new documents)</label>
        </fieldset>
      </FormPage>
    </>
  );
}
