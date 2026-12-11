import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { SaveError } from '@/components/form';
import { Button, Card, Field, Input } from '@/components/ui';
import { ACT_LABEL, DocAct } from './grnForm';

/**
 * The action bar of a gate pass or GRN record: submit and approve at once; reject and cancel ask for a reason first
 * (full page, no pop-up). `note` explains what the current status means.
 */
export function DocActions<T extends { id: string; rowVersion: number }>({ path, d, available, note, onDone }: { path: string; d: T; available: DocAct[]; note?: string | null; onDone: (r: T) => void }) {
  const [asking, setAsking] = useState<DocAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: DocAct) => api<T>(`${path}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  if (!available.length && !note) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => (
          <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending}
            onClick={() => (a === 'cancel' || a === 'reject' ? setAsking(a) : act.mutate(a))}>{ACT_LABEL[a]}</Button>
        ))}
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}
