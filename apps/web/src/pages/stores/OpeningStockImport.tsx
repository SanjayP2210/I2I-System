import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { Alert, Button, Card, Field, Input, PageHeader } from '@/components/ui';

interface Report { dryRun: boolean; total: number; valid: number; errors: { row: number; message: string }[]; created: number; docId: string | null }

/**
 * /stores/opening-stock/import: opening stock from Excel in two steps. The preview (dry run) checks every row and
 * saves nothing; the import saves the clean rows as one draft entry, which is then submitted and approved as usual.
 */
export default function OpeningStockImport() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [preview, setPreview] = useState<Report | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => {
      const body = new FormData();
      body.append('file', file!);
      return api<Report>(`/stores/opening-stock/import?dryRun=${dryRun}&docDate=${docDate}`, { method: 'POST', body });
    },
    onSuccess: async (r) => {
      if (r.dryRun) { setPreview(r); return; }
      await qc.invalidateQueries({ queryKey: ['opening-stock'] });
      if (r.docId) navigate(`/stores/opening-stock/${r.docId}`);
    },
  });
  const reset = () => { setPreview(null); run.reset(); };

  return (
    <>
      <PageHeader title="Import opening stock" description="Load opening stock from Excel. Check the preview first; only clean rows are saved, as a draft entry to submit for approval." />
      <div className="max-w-4xl space-y-4">
        <Card className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Excel file (.xlsx)" htmlFor="file">
              <Input id="file" ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="py-1.5"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }} />
            </Field>
            <Field label="Date of the entry" htmlFor="docDate"><Input id="docDate" type="date" value={docDate} onChange={(e) => { setDocDate(e.target.value); reset(); }} /></Field>
          </div>
          <p className="text-xs text-muted-foreground">
            First sheet, first row is the header. Required columns: <strong>item, godown, qty</strong> (item and godown codes). Optional: location (code in
            that godown), stocktype (FRESH, QC_HOLD or REJECTED; default FRESH), rate (default the item&apos;s purchase rate). Godowns must belong to this branch.
          </p>
          <div className="flex gap-2">
            <Button disabled={!file || run.isPending} onClick={() => run.mutate(true)}>{run.isPending && run.variables ? 'Checking…' : 'Preview'}</Button>
            <Link to="/stores/opening-stock"><Button variant="ghost">Back to list</Button></Link>
          </div>
        </Card>
        {run.error && <Alert>{errorText(run.error)}</Alert>}
        {preview && (
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold">Preview: nothing has been saved yet</h2>
            <p className="text-sm">{preview.total} rows: <strong>{preview.valid} ready</strong>, {preview.errors.length} with errors.</p>
            {preview.errors.length > 0 && (
              <table className="w-full text-sm" aria-label="Rows with errors">
                <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-1">Excel row</th><th className="py-1">Problem</th></tr></thead>
                <tbody>{preview.errors.map((e) => <tr key={e.row} className="border-t border-border"><td className="py-1">{e.row}</td><td className="py-1">{e.message}</td></tr>)}</tbody>
              </table>
            )}
            <Button disabled={!preview.valid || run.isPending} onClick={() => run.mutate(false)}>Import {preview.valid} rows as a draft</Button>
          </Card>
        )}
      </div>
    </>
  );
}
