import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { ImportReport } from '@/lib/types';
import { Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';

type Kind = 'parties' | 'items' | 'ledgers' | 'cities' | 'hsn';

const COLUMNS: Record<Kind, { required: string[]; optional: string[] }> = {
  parties: { required: ['code', 'name'], optional: ['type (CUSTOMER, VENDOR or BOTH; default CUSTOMER)', 'gstin', 'state (name, code or GST code; else from the GSTIN)', 'city (added under the state if new)', 'region (a name in Regions)', 'industry (a name in Industries)', 'paymentterm (code)', 'phone', 'email'] },
  items: { required: ['code', 'name'], optional: ['uom (unit code; default NOS)', 'hsn (an existing HSN/SAC code)', 'salesrate', 'purchaserate'] },
  ledgers: { required: ['code', 'name', 'group (ASSET, LIABILITY, INCOME or EXPENSE)'], optional: ['openingbalance (e.g. 125000.50)'] },
  cities: { required: ['name', 'state (name, code or GST code)'], optional: ['stdcode'] },
  hsn: { required: ['code', 'description', 'gstrate (e.g. 18: an active GST rate)'], optional: [] },
};

/** Two steps: preview (dry run, nothing saved) then import the clean rows. Rows with errors are never imported. */
export default function Import() {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>('parties');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [result, setResult] = useState<ImportReport | null>(null);

  const run = useMutation({
    mutationFn: ({ dryRun }: { dryRun: boolean }) => {
      const body = new FormData();
      body.append('file', file!);
      return api<ImportReport>(`/import/${kind}?dryRun=${dryRun}`, { method: 'POST', body });
    },
    onSuccess: (r) => {
      if (r.dryRun) { setPreview(r); setResult(null); return; }
      setResult(r);
      setPreview(null);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      qc.invalidateQueries({ queryKey: [kind] });
    },
  });

  const reset = () => { setPreview(null); setResult(null); run.reset(); };

  return (
    <>
      <PageHeader title="Data Import" description="Load parties, items, ledgers, cities or HSN codes from Excel. Check the preview first; only clean rows are imported. With master approval on, imported parties, items and ledgers wait for approval." />
      <div className="max-w-4xl space-y-4">
        <Card className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="What are you importing?" htmlFor="kind">
              <Select id="kind" value={kind} onChange={(e) => { setKind(e.target.value as Kind); reset(); }}>
                <option value="parties">Parties (customers and vendors)</option>
                <option value="items">Items</option>
                <option value="ledgers">Ledgers (accounts and opening balances)</option>
                <option value="cities">Cities</option>
                <option value="hsn">HSN and SAC codes</option>
              </Select>
            </Field>
            <Field label="Excel file (.xlsx)" htmlFor="file">
              <Input id="file" ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="py-1.5"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }} />
            </Field>
          </div>
          <div className="text-xs text-muted-foreground">
            First sheet, first row is the header. Required columns: <strong>{COLUMNS[kind].required.join(', ')}</strong>. Optional: {COLUMNS[kind].optional.join(', ')}.
            Codes that already exist are reported as duplicates and skipped.
          </div>
          <Button disabled={!file || run.isPending} onClick={() => run.mutate({ dryRun: true })}>
            {run.isPending && run.variables?.dryRun ? 'Checking…' : 'Preview'}
          </Button>
        </Card>

        {run.error && <Alert>{errorText(run.error)}</Alert>}

        {preview && (
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Preview: nothing has been saved yet</h2>
            <Summary r={preview} />
            {preview.errors.length > 0 && <ErrorTable errors={preview.errors} />}
            <div className="flex items-center gap-3">
              <Button disabled={!preview.valid || run.isPending} onClick={() => run.mutate({ dryRun: false })}>
                {run.isPending ? 'Importing…' : `Import ${preview.valid} clean row${preview.valid === 1 ? '' : 's'}`}
              </Button>
              {preview.errors.length > 0 && <span className="text-xs text-muted-foreground">Rows with errors will be skipped. Fix them in the file and import again.</span>}
            </div>
          </Card>
        )}

        {result && (
          <Alert tone="success">
            Imported {result.created} {kind}. {result.total - result.created > 0 && `${result.total - result.created} row(s) were skipped.`}
          </Alert>
        )}
      </div>
    </>
  );
}

function Summary({ r }: { r: ImportReport }) {
  const box = (label: string, n: number, cls = '') => (
    <div className="rounded-md border border-border p-3"><div className={`text-2xl font-semibold tabular-nums ${cls}`}>{n}</div><div className="text-xs text-muted-foreground">{label}</div></div>
  );
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {box('Rows in file', r.total)}
      {box('Clean rows', r.valid, 'text-green-700')}
      {box('Rows with errors', r.errors.length, r.errors.length ? 'text-red-700' : '')}
      {box('Duplicates', r.duplicates)}
    </div>
  );
}

function ErrorTable({ errors }: { errors: ImportReport['errors'] }) {
  return (
    <div className="max-h-80 overflow-auto rounded-md border border-border">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr><th className="w-24 px-3 py-2">Excel row</th><th className="px-3 py-2">Problem</th></tr>
        </thead>
        <tbody>
          {errors.map((e, i) => <tr key={i} className="border-t border-border"><td className="px-3 py-1.5 tabular-nums">{e.row}</td><td className="px-3 py-1.5">{e.message}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}
