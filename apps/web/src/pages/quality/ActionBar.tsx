import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { SaveError } from '@/components/form';
import { Button, Card, Field, Input } from '@/components/ui';

const ASKS_REASON = ['reject', 'cancel'];

/**
 * The action bar of a GAM or rejection memo record: submit and approve at once; reject and cancel ask for a reason first
 * (full page, no pop-up). `note` explains what the current status means.
 */
export function ActionBar<T extends { id: string; rowVersion: number }, A extends string>({ path, d, available, labels, note, onDone }: {
  path: string; d: T; available: A[]; labels: Record<A, string>; note?: string | null; onDone: (r: T) => void;
}) {
  const [asking, setAsking] = useState<A | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: A) => api<T>(`${path}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  if (!available.length && !note) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => (
          <Button key={a} size="sm" variant={ASKS_REASON.includes(a) ? 'secondary' : 'primary'} disabled={act.isPending}
            onClick={() => (ASKS_REASON.includes(a) ? setAsking(a) : act.mutate(a))}>{labels[a]}</Button>
        ))}
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{labels[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}
