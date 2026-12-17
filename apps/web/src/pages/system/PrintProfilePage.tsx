import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EMPTY_PRINT_PROFILE, LOGO_MAX_BYTES, PRINT_PROFILE_FIELDS, PrintProfile, printProfileProblems } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';

type View = PrintProfile & { logo: string | null; rowVersion: number };
const GROUPS: [string, (keyof PrintProfile)[]][] = [
  ['Letterhead', ['legalName', 'address', 'phone', 'email', 'website', 'gstin', 'pan', 'cin']],
  ['Bank details on invoices and proformas', ['bankName', 'bankBranch', 'bankAccountName', 'bankAccountNo', 'bankIfsc']],
  ['Closing lines', ['invoiceTerms', 'signatory', 'footer']],
];

/** /admin/settings/print (6b): what every printed document carries: logo, address, tax numbers, bank details and closing lines. */
export default function PrintProfilePage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const editable = can(user, 'sys.setting.edit');
  const profile = useQuery({ queryKey: ['print-profile'], queryFn: () => api<View>('/settings/print-profile') });
  const [form, setForm] = useState<PrintProfile>(EMPTY_PRINT_PROFILE);
  /** undefined: unchanged; null: removed; else the new picture. */
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [logoError, setLogoError] = useState('');
  const p = profile.data;
  useEffect(() => { if (p) { setForm(Object.fromEntries(PRINT_PROFILE_FIELDS.map((f) => [f.key, p[f.key] ?? ''])) as unknown as PrintProfile); setLogo(undefined); } }, [p]);
  const save = useMutation({
    mutationFn: () => api<View>('/settings/print-profile', { method: 'PUT', json: { ...form, rowVersion: p!.rowVersion, ...(logo === undefined ? {} : { logo }) } }),
    onSuccess: (r) => qc.setQueryData(['print-profile'], r),
  });
  if (profile.isLoading) return <Loading />;
  if (profile.error) return <Alert>{errorText(profile.error)}</Alert>;
  const problems = printProfileProblems(form);
  const pick = (file: File | undefined) => {
    setLogoError('');
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { setLogoError('Choose a PNG or JPEG picture'); return; }
    if (file.size > LOGO_MAX_BYTES) { setLogoError(`The picture is too large: at most ${LOGO_MAX_BYTES / 1024} KB`); return; }
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result));
    reader.readAsDataURL(file);
  };
  const shown = logo === undefined ? p!.logo : logo;
  return (
    <>
      <PageHeader title="Print layout" description="The letterhead, bank details and logo printed on every document and report" actions={<Link to="/admin/settings"><Button variant="ghost">Back to Settings</Button></Link>} />
      <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <SaveError error={save.error} />
        {save.isSuccess && <Alert tone="success">Saved. The next print uses these details.</Alert>}
        <fieldset disabled={!editable} className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold">Logo</h2>
            {shown ? <img src={shown} alt="Company logo" className="max-h-20 max-w-56" /> : <p className="text-sm text-muted-foreground">No logo: prints start with the company name.</p>}
            <Field label="Picture (PNG or JPEG, at most 300 KB)" htmlFor="logo" error={logoError || undefined}><Input id="logo" type="file" accept="image/png,image/jpeg" onChange={(e) => pick(e.target.files?.[0])} /></Field>
            {shown && <Button type="button" size="sm" variant="secondary" onClick={() => setLogo(null)}>Remove logo</Button>}
          </Card>
          {GROUPS.map(([title, keys]) => (
            <Card key={title} className="space-y-4">
              <h2 className="text-sm font-semibold">{title}</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {PRINT_PROFILE_FIELDS.filter((f) => keys.includes(f.key)).map((f) => (
                  <Field key={f.key} label={f.label} htmlFor={f.key} hint={f.hint} error={problems.find((x) => x.field === f.key)?.message} className={f.long ? 'sm:col-span-2' : undefined}>
                    {f.long ? <Textarea id={f.key} rows={3} maxLength={f.max} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                      : <Input id={f.key} maxLength={f.max} value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />}
                  </Field>
                ))}
              </div>
            </Card>
          ))}
        </fieldset>
        {editable && <Button type="submit" disabled={save.isPending || !!problems.length}>{save.isPending ? 'Saving…' : 'Save'}</Button>}
      </form>
    </>
  );
}
