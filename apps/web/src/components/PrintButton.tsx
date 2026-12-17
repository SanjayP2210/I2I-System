import { useMutation } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { PRINT_DOCS, PrintDocKey } from '@erp/shared';
import { download, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Button } from './ui';

/**
 * Print (6b): downloads the document as a PDF under the company's letterhead. Shown only to a role with the document's
 * Print right (the server checks it again and records each print in the Audit Log).
 */
export function PrintButton({ doc, id }: { doc: PrintDocKey; id: string }) {
  const { user } = useAuth();
  const print = useMutation({ mutationFn: () => download(`/print/${doc}/${id}`, `${doc}.pdf`) });
  if (!can(user, `${PRINT_DOCS[doc]}.print`)) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" size="sm" variant="secondary" disabled={print.isPending} onClick={() => print.mutate()}>
        <Printer className="h-4 w-4" aria-hidden /> {print.isPending ? 'Preparing…' : 'Print'}
      </Button>
      {print.error && <span role="alert" className="text-xs text-destructive">{errorText(print.error)}</span>}
    </span>
  );
}
