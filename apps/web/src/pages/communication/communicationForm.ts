import { BulkStatus, Channel, MessagePurpose, MessageStatus, templateRefusal } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';

type Ref = { id: string; code: string; name: string };
export interface Template { id: string; rowVersion: number; code: string; name: string; channel: Channel; purpose: MessagePurpose; subject: string | null; body: string; dltTemplateId: string | null; isActive: boolean }
export interface Message {
  id: string; rowVersion: number; createdAt: string; channel: Channel; purpose: MessagePurpose; address: string; subject: string | null; body: string; provider: string; status: MessageStatus; attempts: number; error: string | null; sentAt: string | null;
  party: Ref | null; template: Ref | null; bulk: { id: string; docNo: string } | null; queuedByName?: string | null;
}
export interface BulkMessage {
  id: string; rowVersion: number; docNo: string; docDate: string; channel: Channel; purpose: MessagePurpose; subject: string | null; body: string; audience: Audience; remarks: string | null; recipientCount: number; skippedCount: number; status: BulkStatus; reason: string | null;
  enteredBy: string | null; enteredByName: string | null; authByName?: string | null; authAt: string | null; waitingFor?: string | null; template: Ref; branch?: { code: string; name: string }; recipients?: { id: string; address: string; party: Ref }[]; progress?: Record<string, number>;
}
export interface Audience { partyType: 'CUSTOMER' | 'VENDOR' | 'ALL'; stateId?: string | null; partyIds?: string[] }
export interface Preview { recipients: number; skipped: number; skippedSample: { name: string; reason: string }[]; sample: { name: string; address: string }[]; subject: string | null; body: string }

export interface TemplateForm { code: string; name: string; channel: Channel; purpose: MessagePurpose; subject: string; body: string; dltTemplateId: string; isActive: boolean }
export const emptyTemplate = (): TemplateForm => ({ code: '', name: '', channel: 'EMAIL', purpose: 'TRANSACTIONAL', subject: '', body: '', dltTemplateId: '', isActive: true });
export const toTemplateForm = (t: Template): TemplateForm => ({ code: t.code, name: t.name, channel: t.channel, purpose: t.purpose, subject: t.subject ?? '', body: t.body, dltTemplateId: t.dltTemplateId ?? '', isActive: t.isActive });
export function templateFormError(f: TemplateForm): string | null {
  if (!f.code.trim() || !f.name.trim()) return 'Give the code and the name';
  return templateRefusal({ channel: f.channel, subject: f.channel === 'EMAIL' ? f.subject : null, body: f.body });
}
export const templatePayload = (f: TemplateForm) => ({
  code: f.code.trim(), name: f.name.trim(), channel: f.channel, purpose: f.purpose, ...(f.channel === 'EMAIL' ? { subject: f.subject.trim() } : {}), body: f.body, ...(f.channel === 'SMS' && f.dltTemplateId.trim() ? { dltTemplateId: f.dltTemplateId.trim() } : {}), isActive: f.isActive,
});

export interface BulkForm { docDate: string; templateId: string | null; partyType: Audience['partyType']; stateId: string | null; parties: Ref[]; remarks: string }
export const emptyBulk = (today: string): BulkForm => ({ docDate: today, templateId: null, partyType: 'CUSTOMER', stateId: null, parties: [], remarks: '' });
export const bulkPayload = (f: BulkForm) => ({
  docDate: f.docDate, templateId: f.templateId, remarks: f.remarks.trim() || undefined, audience: { partyType: f.partyType, stateId: f.stateId, ...(f.parties.length ? { partyIds: f.parties.map((p) => p.id) } : {}) },
});

/** A failed message may be sent again by a user who may send. */
export const canRetry = (u: PermissionHolder | null, m: Pick<Message, 'status'>) => m.status === 'FAILED' && can(u, 'sys.message.create');

/** "3 sent, 1 failed" for an approved bulk message. */
export function progressText(p: Record<string, number> | undefined): string {
  const parts = [['SENT', 'sent'], ['QUEUED', 'queued'], ['FAILED', 'failed'], ['CANCELLED', 'cancelled']].filter(([k]) => p?.[k]).map(([k, l]) => `${p![k]} ${l}`);
  return parts.join(', ') || 'None queued';
}
