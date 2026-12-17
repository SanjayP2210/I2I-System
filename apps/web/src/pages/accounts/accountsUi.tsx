import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { AccDocStatus, RECEIPT_STATUS_LABEL, ReceiptStatus } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatINR } from '@/lib/format';
import type { Posting } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Badge, Button, Card, Field, Input } from '@/components/ui';
import { ACC_ACT_LABEL, ACC_REASON_ACTS, AccAct, accActions, AccResource } from './accountsForm';

const TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral', RT: 'danger' } as const;

/** Receipt and journal statuses as badges with their word (13: never colour alone). */
export const AccStatusBadge = ({ status }: { status: AccDocStatus | ReceiptStatus }) => <Badge tone={TONE[status]}>{RECEIPT_STATUS_LABEL[status]}</Badge>;

/** Submit, approve, reject and cancel by status and permission; reject and cancel ask for a reason (like the indent page). */
export function AccActions<T>({ path, resource, label, d, onDone }: {
  path: string; resource: AccResource; label: string; d: { id: string; status: AccDocStatus | ReceiptStatus; rowVersion: number }; onDone: (r: T) => void;
}) {
  const { user } = useAuth();
  const [asking, setAsking] = useState<AccAct | null>(null);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (a: AccAct) => api<T>(`${path}/${d.id}/${a}`, { method: 'POST', json: { rowVersion: d.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(null); setReason(''); onDone(r); },
  });
  const available = accActions(user, resource, label, d.status);
  if (!available.length) return null;
  return (
    <Card className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {available.map((a) => (
          <Button key={a} size="sm" variant={a === 'cancel' || a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending}
            onClick={() => (ACC_REASON_ACTS.includes(a) ? setAsking(a) : act.mutate(a))}>{ACC_ACT_LABEL[a]}</Button>
        ))}
        {d.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval; the person who submitted it cannot approve it.</span>}
        {d.status === 'AU' && available.includes('cancel') && <span className="text-xs text-muted-foreground">Posted: cancelling it reverses its ledger rows.</span>}
      </div>
      {asking && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(asking); }}>
          <Field label={`Reason to ${asking}`} htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>{ACC_ACT_LABEL[asking]}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(null)}>Back</Button>
        </form>
      )}
      <SaveError error={act.error} />
    </Card>
  );
}

/** The ledger rows a posted receipt or journal made (and their reversal when cancelled). */
export function PostingsTable({ postings }: { postings: Posting[] }) {
  if (!postings.length) return null;
  return (
    <Card className="overflow-x-auto p-0">
      <h2 className="px-3 pt-3 text-sm font-semibold">Ledger postings</h2>
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Ledger</th><th className="px-3 py-2 text-right">Debit</th><th className="px-3 py-2 text-right">Credit</th></tr>
        </thead>
        <tbody>
          {postings.map((p) => (
            <tr key={p.id} className="border-t border-border">
              <td className="px-3 py-2">{formatDate(p.txnDate)}</td>
              <td className="px-3 py-2">{p.ledgerCode}: {p.ledgerName}{p.reversal && <span className="ml-2"><Badge tone="neutral">Reversal</Badge></span>}</td>
              <td className="px-3 py-2 text-right">{Number(p.debit) ? formatINR(p.debit) : ''}</td>
              <td className="px-3 py-2 text-right">{Number(p.credit) ? formatINR(p.credit) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
