import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fyForStartYear } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { FinancialYear } from '@/lib/types';
import { fyLabel } from '@/lib/workContext';
import { FormPage, useSave } from '@/components/form';
import { Alert, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';

/** A new year is picked by its start year (1 April); its code and dates follow. Later only its state changes. */
export default function FinancialYearForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, isNew ? 'sys.fy.create' : 'sys.fy.edit');
  const record = useQuery({ queryKey: ['financial-years', id], queryFn: () => api<FinancialYear>(`/financial-years/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: 'financial-years', path: '/financial-years', id: isNew ? undefined : id, backTo: '/admin/financial-years' });
  const y = record.data;
  const [startYear, setStartYear] = useState(String(new Date().getFullYear()));
  const [isCurrent, setIsCurrent] = useState(false);
  const [isOpen, setIsOpen] = useState(true);
  const [isActive, setIsActive] = useState(true);
  useEffect(() => { if (y) { setIsCurrent(y.isCurrent); setIsOpen(y.isOpen); setIsActive(y.isActive); } }, [y]);

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Financial year not found.</Alert>;

  const validYear = /^\d{4}$/.test(startYear) && Number(startYear) >= 2000 && Number(startYear) <= 2098;
  const fy = validYear ? fyForStartYear(Number(startYear)) : null;
  const submit = () => {
    if (isNew) { if (fy) save.mutate({ ...fy, isCurrent, isOpen }); return; }
    save.mutate({ isCurrent, isOpen, isActive, rowVersion: y!.rowVersion });
  };

  return (
    <>
      <PageHeader title={isNew ? 'New financial year' : `Financial year ${fyLabel(y!.code)}`} description="1 April to 31 March" />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave && (!isNew || !!fy)} backTo="/admin/financial-years" error={save.error}>
        <fieldset disabled={!canSave} className="space-y-4">
          {isNew ? (
            <Field label="Starts in April of" htmlFor="startYear" error={validYear ? undefined : 'Enter a year such as 2027'}
              hint={fy ? `Code ${fy.code}: ${formatDate(fy.startDate)} to ${formatDate(fy.endDate)}` : undefined}>
              <Input id="startYear" inputMode="numeric" maxLength={4} className="max-w-32" value={startYear} onChange={(e) => setStartYear(e.target.value.trim())} />
            </Field>
          ) : (
            <p className="text-sm">Code <span className="font-mono">{y!.code}</span>: {formatDate(y!.startDate)} to {formatDate(y!.endDate)}</p>
          )}
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={isCurrent} onChange={(e) => setIsCurrent(e.target.checked)} /> Current year (offered first at sign-in; there is one, and it must be open)</label>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={isOpen} onChange={(e) => setIsOpen(e.target.checked)} /> Open (a closed year takes no new documents or numbers)</label>
          {!isNew && <label className="flex items-center gap-2 text-sm"><Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Active (an inactive year cannot be chosen)</label>}
        </fieldset>
      </FormPage>
    </>
  );
}
