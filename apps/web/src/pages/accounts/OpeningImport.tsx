import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, download, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fyLabel } from '@/lib/workContext';
import { formatINR } from '@/lib/format';
import { Alert, Button, Card, Field, Input, PageHeader } from '@/components/ui';
import { canConfirm, errorCsv, OpeningImportReport, rowLabel, suspenseText } from './openingImportForm';

/**
 * /accounts/opening-balances/import: customers' and vendors' open bills and ledger balances from Excel or CSV, for the
 * branch and year chosen at sign-in. Download the template (with the company's ledger and party codes), upload, check
 * (dry run: every row checked, nothing saved), confirm. All or nothing: one row with a problem and nothing is saved.
 * The import saves one draft entry, which is submitted and approved by another user as usual (maker-checker).
 */
export default function OpeningImport() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<OpeningImportReport | null>(null);
  const [result, setResult] = useState<OpeningImportReport | null>(null);
  const branch = user?.context.branch;
  const fy = user?.context.fy;

  const run = useMutation({
    mutationFn: (dryRun: boolean) => {
      const body = new FormData();
      body.append('file', file!);
      return api<OpeningImportReport>(`/accounts/opening-balances/import?dryRun=${dryRun}`, { method: 'POST', body });
    },
    onSuccess: async (r) => {
      if (r.dryRun) { setPreview(r); setResult(null); return; }
      setResult(r);
      setPreview(null);
      await qc.invalidateQueries({ queryKey: ['opening'] });
    },
    // Something changed between the check and the confirm: check again so the rows with a problem are listed.
    onError: (e, dryRun) => { if (!dryRun && e instanceof ApiError && e.code === 'IMPORT_HAS_ERRORS') run.mutate(true); },
  });
  const reset = () => { setPreview(null); setResult(null); run.reset(); };
  const saveErrors = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([errorCsv(preview?.errors ?? [])], { type: 'text/csv' }));
    a.download = 'opening-balances-import-errors.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <>
      <PageHeader title="Import opening balances"
        description="Ledger balances and customers' and vendors' open bills from Excel or CSV. Check the file first; all or nothing: if one row has a problem, nothing is saved. The import is saved as a draft entry that another user approves." />
      <div className="max-w-4xl space-y-4">
        <Card className="space-y-4">
          <p className="text-sm">
            Importing into branch <strong>{branch ? `${branch.code} ${branch.name}` : '(not chosen)'}</strong>, financial year <strong>{fy ? fyLabel(fy.code) : '(not chosen)'}</strong>.
            {' '}To import for another branch or year, change it from the top bar first.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => download('/accounts/opening-balances/template', 'opening-balances-template.xlsx')}>Download Excel template</Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => download('/accounts/opening-balances/template?format=csv', 'opening-balances-template.csv')}>Download CSV template</Button>
            <Button type="button" variant="secondary" size="sm" onClick={() => download('/accounts/opening-balances/template?format=values', 'opening-balances-allowed-values.csv')}>Download allowed values</Button>
          </div>
          <div className="text-xs text-muted-foreground space-y-1">
            <p>First sheet, first row is the header. Required columns: <strong>ledger, debit, credit</strong>. Optional: party, refno, refdate, duedate (dates YYYY-MM-DD), remarks.</p>
            <p>A ledger balance is one row with its ledger code. A customer&apos;s or vendor&apos;s open bill is one row with the party code and the bill number (refno); a customer&apos;s bill is a debit, a vendor&apos;s a credit. Each row is either a debit or a credit. The difference between debit and credit goes to the opening suspense ledger.</p>
          </div>
          <Field label="Excel (.xlsx) or CSV file" htmlFor="file">
            <Input id="file" ref={fileRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="py-1.5"
              onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }} />
          </Field>
          <div className="flex gap-2">
            <Button disabled={!file || !branch || !fy || run.isPending} onClick={() => run.mutate(true)}>{run.isPending && run.variables ? 'Checking…' : 'Check file'}</Button>
            <Link to="/accounts/opening-balances"><Button variant="ghost">Back to list</Button></Link>
          </div>
        </Card>

        {run.error && <Alert>{errorText(run.error)}</Alert>}

        {preview && (
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold">Check result: nothing has been saved yet</h2>
            <Summary r={preview} />
            {preview.errors.length > 0 && (
              <>
                <div className="max-h-80 overflow-auto rounded-md border border-border">
                  <table className="w-full text-sm" aria-label="Rows with a problem">
                    <thead className="sticky top-0 bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <tr><th className="w-28 px-3 py-2">Excel row</th><th className="px-3 py-2">Problem</th></tr>
                    </thead>
                    <tbody>
                      {preview.errors.map((e, i) => <tr key={i} className="border-t border-border"><td className="px-3 py-1.5 tabular-nums">{rowLabel(e.row)}</td><td className="px-3 py-1.5">{e.message}</td></tr>)}
                    </tbody>
                  </table>
                </div>
                <Alert>Nothing can be imported until every row is correct. Fix the rows in the file and check it again.</Alert>
              </>
            )}
            <div className="flex items-center gap-3">
              <Button disabled={!canConfirm(preview) || run.isPending} onClick={() => run.mutate(false)}>
                {run.isPending && !run.variables ? 'Importing…' : `Confirm: import ${preview.valid} line${preview.valid === 1 ? '' : 's'} as a draft`}
              </Button>
              {preview.errors.length > 0 && <Button type="button" variant="secondary" onClick={saveErrors}>Download the error list (CSV)</Button>}
            </div>
          </Card>
        )}

        {result && (
          <Card className="space-y-4">
            <Alert tone="success">Imported {result.created} line{result.created === 1 ? '' : 's'} as a draft opening balance entry. Open it, check it and submit it for approval.</Alert>
            <Summary r={result} />
            {result.docId && <Button onClick={() => navigate(`/accounts/opening-balances/${result.docId}`)}>Open the draft entry</Button>}
          </Card>
        )}
      </div>
    </>
  );
}

function Summary({ r }: { r: OpeningImportReport }) {
  const box = (label: string, value: string | number, cls = '') => (
    <div className="rounded-md border border-border p-3"><div className={`text-xl font-semibold tabular-nums ${cls}`}>{value}</div><div className="text-xs text-muted-foreground">{label}</div></div>
  );
  const b = r.breakdown;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {box('Rows in file', r.total)}
        {box(r.dryRun ? 'Ready to import' : 'Imported', r.dryRun ? r.valid : r.created, 'text-green-700')}
        {box('Problems', r.errors.length, r.errors.length ? 'text-red-700' : '')}
        {box('Financial year', fyLabel(r.fyCode))}
      </div>
      {!r.errors.length && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
          {box('Ledger lines', b.ledgerLines)}
          {box('Customer bills', b.customerLines)}
          {box('Vendor bills', b.vendorLines)}
          {box('Total debit', formatINR(b.totalDebit))}
          {box('Total credit', formatINR(b.totalCredit))}
          {box('To suspense', suspenseText(b.suspense, formatINR))}
        </div>
      )}
    </div>
  );
}
