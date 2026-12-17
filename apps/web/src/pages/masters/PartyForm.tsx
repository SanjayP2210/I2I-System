import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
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
import { RefSelect } from '@/components/RefSelect';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { DraftToggle, MasterApprovalPanel } from '@/components/MasterApproval';

/** Same rule as the API (apps/api masters GSTIN_RE). */
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const schema = z.object({
  code: z.string().trim().min(1, 'Code is required').max(30),
  name: z.string().trim().min(1, 'Name is required').max(200),
  type: z.enum(PARTY_TYPES),
  gstin: z.string().trim().toUpperCase().refine((v) => !v || GSTIN_RE.test(v), 'GSTIN must be 15 characters, e.g. 27ABCDE1234F1Z5'),
  pan: z.string().trim().toUpperCase().refine((v) => !v || PAN_RE.test(v), 'PAN must be 10 characters, e.g. ABCDE1234F'),
  cityId: z.string().nullable(),
  stateId: z.string().nullable(),
  paymentTermId: z.string().nullable(),
  marketingUserId: z.string().nullable(),
  phone: z.string().trim(),
  email: z.string().trim().refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email'),
  regionId: z.string().nullable(),
  industryId: z.string().nullable(),
  noPromotions: z.boolean(),
  isActive: z.boolean(),
  /** 4b: what a credit client may owe; blank: no limit. */
  creditLimit: z.string().trim().refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0 && Math.round(Number(v) * 100) === Number(v) * 100), 'Give the limit in rupees and paise, zero or more'),
  tdsSectionId: z.string().nullable(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const empty: FormIn = { code: '', name: '', type: 'CUSTOMER', gstin: '', pan: '', cityId: null, stateId: null, paymentTermId: null, marketingUserId: null, phone: '', email: '', regionId: null, industryId: null, noPromotions: false, isActive: true, creditLimit: '', tdsSectionId: null };

export default function PartyForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'mst.party.create' : 'mst.party.edit');
  const record = useQuery({ queryKey: ['parties', id], queryFn: () => api<Party>(`/masters/parties/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'parties', path: '/masters/parties', id: isNew ? undefined : id, backTo: '/masters/parties' });
  const [draft, setDraft] = useState(false);

  const p = record.data;
  const { register, control, watch, setValue, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    values: p ? {
      code: p.code, name: p.name, type: p.type, gstin: p.gstin ?? '', pan: p.pan ?? '', cityId: p.cityId, stateId: p.stateId,
      paymentTermId: p.paymentTermId, marketingUserId: p.marketingUserId ?? null, phone: p.phone ?? '', email: p.email ?? '', regionId: p.regionId ?? null, industryId: p.industryId ?? null, noPromotions: !!p.noPromotions, isActive: p.isActive,
      creditLimit: p.creditLimit === null || p.creditLimit === undefined ? '' : String(Number(p.creditLimit)), tdsSectionId: p.tdsSectionId ?? null,
    } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Party not found.</Alert>;

  /** The TDS section is sent only when the user may see TDS Sections (otherwise the field is hidden and kept as it is). */
  const tdsVisible = can(user, 'acc.tds_section.view');
  const submit = handleSubmit(({ creditLimit, tdsSectionId, ...v }) => save.mutate({
    ...blankToNull(v), creditLimit: creditLimit ? Number(creditLimit) : null, ...(tdsVisible ? { tdsSectionId: tdsSectionId || null } : {}),
    draft, ...(p ? { rowVersion: p.rowVersion } : {}),
  }));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader title={isNew ? 'New party' : `${p?.name}`} description={isNew ? 'Customer or vendor' : `Party ${p?.code}`} />
      {p && <MasterApprovalPanel record={p} path="/masters/parties" queryKey="parties" approvePerm="mst.party.approve" backTo="/masters/parties" />}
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
          <Field label="Marketing user" htmlFor="marketingUserId" hint="Owns the party: Sales users see their own parties and their reports'">
            <Controller control={control} name="marketingUserId" render={({ field }) => (
              <RefSelect id="marketingUserId" endpoint="/masters/parties/marketing-users" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="None (or yourself, for Sales)"
                label={(x: { fullName: string; username: string }) => `${x.fullName} (${x.username})`} current={p?.marketingUser ? { ...p.marketingUser, username: '' } : null} />
            )} />
          </Field>
          <Field label="Payment terms" htmlFor="paymentTermId">
            <Controller control={control} name="paymentTermId" render={({ field }) => (
              <RefSelect id="paymentTermId" endpoint="/masters/payment-terms" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="None"
                label={(t: { code: string; name: string }) => `${t.code}: ${t.name}`} current={p?.paymentTerm ?? null} />
            )} />
          </Field>
          <Field label="Credit limit (₹)" htmlFor="creditLimit" error={errors.creditLimit?.message} hint="Invoice Clearance stops a credit client owing more than this with the order; blank: no limit">
            <Input id="creditLimit" type="number" min={0} step="0.01" {...register('creditLimit')} />
          </Field>
          {tdsVisible && (
            <Field label="TDS section" htmlFor="tdsSectionId" hint="Deducted on this vendor's bills unless the bill says otherwise">
              <Controller control={control} name="tdsSectionId" render={({ field }) => (
                <RefSelect id="tdsSectionId" endpoint="/accounts/tds-sections" filter={{ on: today }} value={field.value} onChange={field.onChange} allowEmpty emptyLabel="None"
                  label={(t: { code: string; name: string; ratePct: string | number }) => `${t.code}: ${t.name} (${Number(t.ratePct)}%)`} current={p?.tdsSection ?? null} />
              )} />
            </Field>
          )}
          <Field label="GSTIN" htmlFor="gstin" error={errors.gstin?.message}><Input id="gstin" className="font-mono uppercase" maxLength={15} {...register('gstin')} /></Field>
          <Field label="PAN" htmlFor="pan" error={errors.pan?.message}><Input id="pan" className="font-mono uppercase" maxLength={10} {...register('pan')} /></Field>
          <Field label="State" htmlFor="stateId" hint="Taken from the city, or from the GSTIN, when left empty">
            <Controller control={control} name="stateId" render={({ field }) => (
              <RefSelect id="stateId" endpoint="/masters/states" value={field.value} allowEmpty emptyLabel="None" current={p?.state ?? null}
                onChange={(x) => { field.onChange(x); setValue('cityId', null); }}
                label={(s: { name: string; gstStateCode: string | null }) => `${s.name}${s.gstStateCode ? ` (${s.gstStateCode})` : ''}`} />
            )} />
          </Field>
          <Field label="City" htmlFor="cityId" hint="Cities of the state chosen; add new ones in Geography">
            <Controller control={control} name="cityId" render={({ field }) => (
              <RefSelect id="cityId" endpoint="/masters/cities" filter={{ stateId: watch('stateId') ?? undefined }} value={field.value} onChange={field.onChange}
                allowEmpty searchable emptyLabel="None" label={(c: { name: string }) => c.name} current={p?.city ?? null} />
            )} />
          </Field>
          <Field label="Region" htmlFor="regionId" hint="The sales region of the Order and Invoice Reports; blank: the state. An Admin keeps the list in Regions">
            <Controller control={control} name="regionId" render={({ field }) => (
              <RefSelect id="regionId" endpoint="/masters/regions" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="None"
                label={(x: { name: string }) => x.name} current={p?.region ?? null} />
            )} />
          </Field>
          <Field label="Industry" htmlFor="industryId" hint="The Invoice Report adds sales up by it. An Admin keeps the list in Industries">
            <Controller control={control} name="industryId" render={({ field }) => (
              <RefSelect id="industryId" endpoint="/masters/industries" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="None"
                label={(x: { name: string }) => x.name} current={p?.industry ?? null} />
            )} />
          </Field>
          <Field label="Phone" htmlFor="phone"><Input id="phone" type="tel" {...register('phone')} /></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><Checkbox {...register('noPromotions')} /> No promotional messages</label>
          <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" {...register('email')} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active (inactive parties cannot be used on new documents)</label>
        </fieldset>
        {canSave && <DraftToggle checked={draft} onChange={setDraft} />}
      </FormPage>
    </>
  );
}
