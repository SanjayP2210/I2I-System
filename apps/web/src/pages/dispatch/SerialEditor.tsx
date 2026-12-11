import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatNumber } from '@/lib/format';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Textarea } from '@/components/ui';
import { serialsFromText, serialsToText } from './challanForm';

interface SerialLine { id: string; seq: number; qty: string; item: { code: string; name: string }; serials: string[]; challanLineId?: string | null }

/**
 * Dispatch Sr. No. on a challan or an invoice (08): one box per line, a serial number per line of text (or
 * comma-separated), at most one per unit. The server refuses a serial already dispatched elsewhere. Lines of an
 * invoice made from a challan show the challan's serials, read-only.
 */
export function SerialEditor<T extends { id: string; rowVersion: number }>({ path, doc, lines, readOnly, onSaved }: {
  path: string; doc: T; lines: SerialLine[]; readOnly?: boolean; onSaved: (r: T) => void;
}) {
  const { user } = useAuth();
  const editable = !readOnly && can(user, 'dis.serial.create');
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, serialsToText(l.serials)])));
  const own = lines.filter((l) => !l.challanLineId);
  const problems = own.flatMap((l) => serialsFromText(text[l.id] ?? '').problems.map((p) => `Line ${l.seq}: ${p}`));
  const save = useMutation({
    mutationFn: () => api<T>(`${path}/serials`, { method: 'PUT', json: { rowVersion: doc.rowVersion, lines: own.map((l) => ({ lineId: l.id, serials: serialsFromText(text[l.id] ?? '').serials })) } }),
    onSuccess: onSaved,
  });
  if (!lines.length) return null;
  return (
    <Card className="space-y-3">
      <h2 className="text-sm font-semibold">Serial numbers</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {lines.map((l) => {
          const count = serialsFromText(text[l.id] ?? '').serials.length;
          return (
            <label key={l.id} className="space-y-1 text-sm">
              <span className="block">Line {l.seq}: {l.item.code} · {count} of {formatNumber(l.qty)}{l.challanLineId ? ' (from the challan)' : ''}</span>
              <Textarea aria-label={`Serial numbers for line ${l.seq}`} rows={3} className="font-mono text-xs" disabled={!editable || !!l.challanLineId}
                value={text[l.id] ?? ''} onChange={(e) => setText({ ...text, [l.id]: e.target.value })} placeholder="One serial number per line" />
            </label>
          );
        })}
      </div>
      {problems.length > 0 && <Alert>{problems.join('; ')}</Alert>}
      <SaveError error={save.error} />
      {editable && own.length > 0 && <Button size="sm" disabled={save.isPending || problems.length > 0} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : 'Save serial numbers'}</Button>}
    </Card>
  );
}
