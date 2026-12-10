import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { LEDGER_GROUPS } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Ledger } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { DraftToggle, MasterApprovalPanel } from '@/components/MasterApproval';
import { GROUP_LABEL } from './Ledgers';

const schema = z.object({
  code: z.string().trim().min(1, 'Code is required').max(30),
  name: z.string().trim().min(1, 'Name is required').max(200),
  group: z.enum(LEDGER_GROUPS),
  openingBalance: z.coerce.number<string>().multipleOf(0.01, 'At most 2 decimals'),
  isActive: z.boolean(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

const empty: FormIn = { code: '', name: '', group: 'ASSET', openingBalance: '0', isActive: true };

export default function LedgerForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'mst.ledger.create' : 'mst.ledger.edit');
  const record = useQuery({ queryKey: ['ledgers', id], queryFn: () => api<Ledger>(`/masters/ledgers/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'ledgers', path: '/masters/ledgers', id: isNew ? undefined : id, backTo: '/masters/ledgers' });
  const [draft, setDraft] = useState(false);

  const l = record.data;
  const { register, handleSubmit, formState: { errors } } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    values: l ? { code: l.code, name: l.name, group: l.group, openingBalance: l.openingBalance, isActive: l.isActive } : empty,
  });

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Ledger not found.</Alert>;

  const submit = handleSubmit((v) => save.mutate({ ...v, draft, ...(l ? { rowVersion: l.rowVersion } : {}) }));

  return (
    <>
      <PageHeader title={isNew ? 'New ledger' : `${l?.name}`} description={isNew ? 'Account' : `Ledger ${l?.code}`} />
      {l && <MasterApprovalPanel record={l} path="/masters/ledgers" queryKey="ledgers" approvePerm="mst.ledger.approve" backTo="/masters/ledgers" />}
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/masters/ledgers" error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" htmlFor="code" error={errors.code?.message}><Input id="code" {...register('code')} /></Field>
          <Field label="Name" htmlFor="name" error={errors.name?.message}><Input id="name" {...register('name')} /></Field>
          <Field label="Group" htmlFor="group">
            <Select id="group" {...register('group')}>
              {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Opening balance (₹)" htmlFor="openingBalance" error={errors.openingBalance?.message} hint="Negative for a credit balance">
            <Input id="openingBalance" type="number" step="0.01" {...register('openingBalance')} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox {...register('isActive')} /> Active</label>
        </fieldset>
        {canSave && <DraftToggle checked={draft} onChange={setDraft} />}
      </FormPage>
    </>
  );
}
