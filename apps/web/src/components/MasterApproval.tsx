import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MASTER_APPROVAL_LABELS, MasterApprovalStatus } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import { MasterApprovalFields } from '@/lib/types';
import { SaveError } from './form';
import { Alert, Badge, Button, Card, Checkbox, Field, Textarea } from './ui';

const TONE: Record<MasterApprovalStatus, 'neutral' | 'warning' | 'success' | 'danger'> = { DRAFT: 'neutral', SUBMITTED: 'warning', APPROVED: 'success', REJECTED: 'danger' };
export const ApprovalBadge = ({ status }: { status: MasterApprovalStatus }) => <Badge tone={TONE[status]}>{MASTER_APPROVAL_LABELS[status]}</Badge>;

/** "Keep as draft" on a master form; shown only while the company has master approval on. */
export function DraftToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const { user } = useAuth();
  if (!user?.masterApprovalRequired) return null;
  return (
    <label className="flex items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Keep as draft<span className="block text-xs text-muted-foreground">Not sent for approval yet. Saving without this sends it to an approver; documents can use it only once approved.</span></span>
    </label>
  );
}

/**
 * Approval status of a master, with Approve and Reject (reason required) for an approver who did not enter it.
 * The server checks the same rules (maker-checker, Approval Rules); this only hides what it would refuse.
 */
export function MasterApprovalPanel({ record, path, queryKey, approvePerm, backTo }: {
  record: MasterApprovalFields & { id: string; rowVersion: number }; path: string; queryKey: string; approvePerm: string; backTo: string;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [reason, setReason] = useState('');
  const decide = useMutation({
    mutationFn: (a: 'approve' | 'reject') => api(`${path}/${record.id}/${a}`, { method: 'POST', json: { rowVersion: record.rowVersion, ...(a === 'reject' ? { reason } : {}) } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: [queryKey], refetchType: 'all' }); navigate(backTo); },
  });
  if (!user?.masterApprovalRequired && record.approvalStatus === 'APPROVED') return null;
  const own = record.enteredBy === user?.userId;
  const canDecide = record.approvalStatus === 'SUBMITTED' && can(user, approvePerm);
  return (
    <Card className="mb-4 max-w-4xl space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <ApprovalBadge status={record.approvalStatus} />
        {record.enteredByName && <span>Entered by <span className="font-medium">{record.enteredByName}</span></span>}
        {record.approvedByName && record.approvedAt && <span>{record.approvalStatus === 'REJECTED' ? 'Rejected' : 'Approved'} by <span className="font-medium">{record.approvedByName}</span> on {formatDateTime(record.approvedAt)}</span>}
      </div>
      {record.approvalStatus === 'REJECTED' && record.rejectReason && <Alert>Rejected: {record.rejectReason}. Correct it and save to send it for approval again.</Alert>}
      {record.approvalStatus !== 'APPROVED' && <p className="text-xs text-muted-foreground">Documents can use this master only once it is approved.</p>}
      {canDecide && (own
        ? <p className="text-sm text-muted-foreground">You entered or last changed this master, so another user must approve it.</p>
        : (
          <div className="space-y-3">
            <SaveError error={decide.error} />
            <Field label="Reason (needed to reject)" htmlFor="rejectReason"><Textarea id="rejectReason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="flex gap-2">
              <Button disabled={decide.isPending} onClick={() => decide.mutate('approve')}>Approve</Button>
              <Button variant="destructive" disabled={decide.isPending || !reason.trim()} onClick={() => decide.mutate('reject')}>Reject</Button>
            </div>
          </div>
        ))}
    </Card>
  );
}
