import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can, isHidden } from '@/lib/permissions';
import { Item } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { ITEM_SOURCES, TAX_CATEGORIES, TAX_CATEGORY_CODES } from '@erp/shared';
import { DraftToggle, MasterApprovalPanel } from '@/components/MasterApproval';

/** Rates are numeric(18,4) (01_DECISIONS #29). */
const rate = z.coerce.number<string>().min(0, 'Cannot be negative').multipleOf(0.0001, 'At most 4 decimals');

const schema = z.object({
  // Blank on a new item: the part code comes from the company's rule (Settings).
  code: z.string().trim().max(40),
  itemGroup: z.string().trim().max(10),
  itemType: z.string().trim().max(10),
  source: z.string(),
  taxCategory: z.string(),
  // 5a: months of warranty from the invoice date; blank = the company's default (Settings).
  warrantyMonths: z.string().trim().regex(/^\d{0,3}$/, 'Whole months, 0 to 240').refine((v) => !v || Number(v) <= 240, 'At most 240 months'),
  name: z.string().trim().min(1, 'Name is required').max(200),
  uomId: z.string().min(1, 'Choose a unit'),
  hsnId: z.string().nullable(),
  salesRate: rate,
  purchaseRate: rate,
  isActive: z.boolean(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const empty: FormIn = { code: '', itemGroup: '', itemType: '', source: '', taxCategory: '', warrantyMonths: '', name: '', uomId: '', hsnId: null, salesRate: '0', purchaseRate: '0', isActive: true };

/** Item Master: the unit and the HSN/SAC code come from their masters; the GST rate is the HSN code's rate. */
export default function ItemForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'mst.item.create' : 'mst.item.edit');
  const hideCost = isHidden(user, 'purchase_rate');
  const record = useQuery({ queryKey: ['items', id], queryFn: () => api<Item>(`/masters/items/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'items', path: '/masters/items', id: isNew ? undefined : id, backTo: '/masters/items' });
  const [draft, setDraft] = useState(false);

  const it = record.data;
  const { register, control, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    // A hidden purchase rate keeps its '0' placeholder (valid) and is never sent; the server strips it for these roles anyway.
    resolver: zodResolver(schema),
    values: it ? { code: it.code, itemGroup: it.itemGroup ?? '', itemType: it.itemType ?? '', source: it.source ?? '', taxCategory: it.taxCategory ?? '', warrantyMonths: it.warrantyMonths == null ? '' : String(it.warrantyMonths), name: it.name, uomId: it.uomId, hsnId: it.hsnId, salesRate: it.salesRate, purchaseRate: it.purchaseRate ?? '0', isActive: it.isActive } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Item not found.</Alert>;

  const submit = handleSubmit(({ purchaseRate, code, itemGroup, itemType, source, taxCategory, warrantyMonths, ...v }) => save.mutate({
    ...v, ...(code ? { code } : {}), itemGroup: itemGroup || null, itemType: itemType || null, source: source || null, taxCategory: taxCategory || null, warrantyMonths: warrantyMonths ? Number(warrantyMonths) : null, draft, ...(hideCost ? {} : { purchaseRate }), ...(it ? { rowVersion: it.rowVersion } : {}) }));

  return (
    <>
      <PageHeader title={isNew ? 'New item' : `${it?.name}`} description={isNew ? 'Product, raw material or service' : `Item ${it?.code}`} />
      {it && <MasterApprovalPanel record={it} path="/masters/items" queryKey="items" approvePerm="mst.item.approve" backTo="/masters/items" />}
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/masters/items" error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="code" error={errors.code?.message} hint={isNew ? 'Leave blank to make it from the company\'s part code rule (group, type, year, serial)' : undefined}><Input id="code" {...register('code')} /></Field>
          <Field label="Name" htmlFor="name" error={errors.name?.message}><Input id="name" {...register('name')} /></Field>
          <Field label="Item group (e.g. 03)" htmlFor="itemGroup"><Input id="itemGroup" maxLength={10} {...register('itemGroup')} /></Field>
          <Field label="Item type (e.g. TP)" htmlFor="itemType"><Input id="itemType" maxLength={10} {...register('itemType')} /></Field>
          <Field label="Source" htmlFor="source" hint="Make or buy: drives planning and purchase">
            <Select id="source" {...register('source')}>
              <option value="">Not set</option>
              {(Object.keys(ITEM_SOURCES) as (keyof typeof ITEM_SOURCES)[]).map((k) => <option key={k} value={k}>{ITEM_SOURCES[k]}</option>)}
            </Select>
          </Field>
          <Field label="Tax category" htmlFor="taxCategory" hint="Blank: the HSN code's category. Set it only when this item differs (01 #41)">
            <Select id="taxCategory" {...register('taxCategory')}>
              <option value="">As the HSN code{it?.hsn?.taxCategory ? ` (${TAX_CATEGORIES[it.hsn.taxCategory as keyof typeof TAX_CATEGORIES]})` : ''}</option>
              {TAX_CATEGORY_CODES.map((k) => <option key={k} value={k}>{TAX_CATEGORIES[k]}</option>)}
            </Select>
          </Field>
          <Field label="Warranty (months)" htmlFor="warrantyMonths" error={errors.warrantyMonths?.message} hint="From the invoice date. Blank: the company's default (Settings)">
            <Input id="warrantyMonths" type="number" min={0} max={240} step="1" {...register('warrantyMonths')} />
          </Field>
          <Field label="Unit" htmlFor="uomId" error={errors.uomId?.message}>
            <Controller control={control} name="uomId" render={({ field }) => (
              <RefSelect id="uomId" endpoint="/masters/uoms" value={field.value} onChange={(x) => field.onChange(x ?? '')} label={(u: { code: string; name: string }) => `${u.code} (${u.name})`} current={it?.uom ?? null} />
            )} />
          </Field>
          <Field label="HSN / SAC code" htmlFor="hsnId" hint={it?.hsn ? `GST ${it.hsn.tax.code}` : 'The GST rate comes from the HSN code'}>
            <Controller control={control} name="hsnId" render={({ field }) => (
              <RefSelect id="hsnId" endpoint="/masters/hsn" value={field.value} onChange={field.onChange} allowEmpty searchable emptyLabel="None"
                label={(h: { code: string; description: string; tax?: { code: string } }) => `${h.code} ${h.description}${h.tax ? ` (${h.tax.code})` : ''}`} current={it?.hsn ?? null} />
            )} />
          </Field>
          <Field label="Sales rate (₹)" htmlFor="salesRate" error={errors.salesRate?.message}><Input id="salesRate" type="number" min={0} step="0.0001" {...register('salesRate')} /></Field>
          {!hideCost && (
            <Field label="Purchase rate (₹)" htmlFor="purchaseRate" error={errors.purchaseRate?.message}><Input id="purchaseRate" type="number" min={0} step="0.0001" {...register('purchaseRate')} /></Field>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active (inactive items cannot be used on new documents)</label>
        </fieldset>
        {canSave && <DraftToggle checked={draft} onChange={setDraft} />}
      </FormPage>
    </>
  );
}
