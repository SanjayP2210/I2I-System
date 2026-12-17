/**
 * Communication (Phase 5 slice 5g; 08 "Communication Module"; legacy Email Type Master, Email Bulk Entry, SMS Template,
 * SMS Bulk Entry): email and SMS templates, the message log and bulk messages. Messages leave through a provider
 * adapter in a background job, never inside the user's request (02 rule 9).
 */

export const CHANNELS = { EMAIL: 'Email', SMS: 'SMS' } as const;
export type Channel = keyof typeof CHANNELS;
export const CHANNEL_CODES = Object.keys(CHANNELS) as Channel[];

/** What a message is for. Promotional ones never go to a party that asked for none. */
export const MESSAGE_PURPOSES = { TRANSACTIONAL: 'Transactional', PROMOTIONAL: 'Promotional' } as const;
export type MessagePurpose = keyof typeof MESSAGE_PURPOSES;
export const MESSAGE_PURPOSE_CODES = Object.keys(MESSAGE_PURPOSES) as MessagePurpose[];

export const BULK_MESSAGE_DOC = { docType: 'sys.bulk_message', series: 'BM', label: 'Bulk message' } as const;

// ---------------------------------------------------------------- providers and settings

/** Email and SMS providers. SMTP (6c) is the company's own mail server. No real SMS provider yet (16 Open questions). */
export const MESSAGE_PROVIDERS = {
  SMTP: { name: 'Own mail server (SMTP)', test: false, channels: ['EMAIL'] },
  FAKE: { name: 'Test provider: always succeeds, sends nothing', test: true, channels: ['EMAIL', 'SMS'] },
  FAKE_FAIL: { name: 'Test provider: always fails (retry test)', test: true, channels: ['EMAIL', 'SMS'] },
} as const;
export type MessageProvider = keyof typeof MESSAGE_PROVIDERS;
export const MESSAGE_PROVIDER_CODES = Object.keys(MESSAGE_PROVIDERS) as MessageProvider[];
export const providersFor = (channel: Channel): MessageProvider[] => MESSAGE_PROVIDER_CODES.filter((p) => (MESSAGE_PROVIDERS[p].channels as readonly string[]).includes(channel));
export const isMessageProvider = (v: string): v is MessageProvider => Object.prototype.hasOwnProperty.call(MESSAGE_PROVIDERS, v);

/** A company's messaging settings (no secrets). */
export interface MessagingSettings { emailProvider: string; emailFrom: string; emailFromName: string; smsProvider: string; smsSenderId: string; maxAttempts: number; bulkMaxRecipients: number;
  /** 6c: the mail server. Its password is stored encrypted apart, never in settings. */
  smtpHost: string; smtpPort: number; smtpSecurity: 'STARTTLS' | 'TLS'; smtpUsername: string }
export const DEFAULT_MESSAGING: MessagingSettings = { emailProvider: '', emailFrom: '', emailFromName: '', smsProvider: '', smsSenderId: '', maxAttempts: 3, bulkMaxRecipients: 1000, smtpHost: '', smtpPort: 587, smtpSecurity: 'STARTTLS', smtpUsername: '' };
/** Ports a mail server takes messages on. */
export const SMTP_PORTS = [25, 465, 587, 2525] as const;
export const messagingSettingsOf = (s: Partial<MessagingSettings> | null | undefined): MessagingSettings => ({ ...DEFAULT_MESSAGING, ...(s ?? {}) });

/** Why a channel cannot send, or null: no provider chosen, an unknown one, or a test provider in production. */
export function providerRefusal(channel: Channel, s: MessagingSettings, production: boolean): string | null {
  const p = channel === 'EMAIL' ? s.emailProvider : s.smsProvider;
  if (!p) return `No ${CHANNELS[channel]} provider is chosen: set it in Settings first`;
  if (!isMessageProvider(p)) return `${CHANNELS[channel]} provider "${p}" is not available: choose one in Settings`;
  if (!(MESSAGE_PROVIDERS[p].channels as readonly string[]).includes(channel)) return `${MESSAGE_PROVIDERS[p].name} does not send ${CHANNELS[channel]}`;
  if (p === 'SMTP' && !s.smtpHost.trim()) return 'Enter the mail server in Settings first';
  if (p === 'SMTP' && !s.emailFrom.trim()) return 'Enter the sender address in Settings first';
  return MESSAGE_PROVIDERS[p].test && production ? `${p} is a test provider and is not used in production` : null;
}

// ---------------------------------------------------------------- templates

/** What a template may name, filled from the party, the company and the branch. */
export const TEMPLATE_VARIABLES = { party_name: 'Customer or vendor name', party_code: 'Party code', company: 'Company name', branch: 'Branch name', date: 'Today' } as const;
export type TemplateVariable = keyof typeof TEMPLATE_VARIABLES;

/** The {{names}} a text uses, once each. */
export const templateVariables = (text: string): string[] => [...new Set([...text.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]))];
/** Fills the {{names}}; a name with no value stays as it is (see templateRefusal). */
export const fillTemplate = (text: string, values: Readonly<Record<string, string>>): string => text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (k in values ? values[k] : m));

export const SMS_MAX_LENGTH = 1000;
/** Why a template is refused, or null: an email has a subject, an SMS does not and is short; only known {{names}}. */
export function templateRefusal(t: { channel: Channel; subject?: string | null; body: string }): string | null {
  if (!t.body.trim()) return 'Write the message';
  if (t.channel === 'EMAIL' && !t.subject?.trim()) return 'An email template needs a subject';
  if (t.channel === 'SMS' && t.subject?.trim()) return 'An SMS has no subject';
  if (t.channel === 'SMS' && t.body.length > SMS_MAX_LENGTH) return `An SMS has at most ${SMS_MAX_LENGTH} characters`;
  const unknown = templateVariables(`${t.subject ?? ''} ${t.body}`).filter((v) => !(v in TEMPLATE_VARIABLES));
  if (unknown.length) return `Unknown field ${unknown.map((u) => `{{${u}}}`).join(', ')}: use ${Object.keys(TEMPLATE_VARIABLES).map((k) => `{{${k}}}`).join(', ')}`;
  return /\{\{|\}\}/.test(`${t.subject ?? ''} ${t.body}`.replace(/\{\{\s*[a-z_]+\s*\}\}/g, '')) ? 'A {{field}} is not closed or is misspelt' : null;
}

// ---------------------------------------------------------------- addresses

/** An Indian mobile number as 10 digits (spaces, dashes, +91 and a leading 0 dropped), or null. */
export function normalMobile(v: string | null | undefined): string | null {
  const d = (v ?? '').replace(/[\s\-().]/g, '').replace(/^\+?91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
export const normalEmail = (v: string | null | undefined): string | null => {
  const e = (v ?? '').trim().toLowerCase();
  return e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
};
/** Where a channel reaches a party, or null when it has no usable address. */
export const addressFor = (channel: Channel, p: { email?: string | null; phone?: string | null }): string | null => (channel === 'EMAIL' ? normalEmail(p.email) : normalMobile(p.phone));

/** Why a party is left out of a message, or null. */
export function recipientSkip(channel: Channel, purpose: MessagePurpose, p: { email?: string | null; phone?: string | null; noPromotions?: boolean; isActive?: boolean }): string | null {
  if (p.isActive === false) return 'Inactive party';
  if (purpose === 'PROMOTIONAL' && p.noPromotions) return 'Asked for no promotional messages';
  return addressFor(channel, p) ? null : channel === 'EMAIL' ? 'No valid email address' : 'No valid mobile number';
}

// ---------------------------------------------------------------- the log and bulk messages

export const MESSAGE_STATUSES = { QUEUED: 'Queued', SENT: 'Sent', FAILED: 'Failed', CANCELLED: 'Cancelled' } as const;
export type MessageStatus = keyof typeof MESSAGE_STATUSES;
export const MESSAGE_STATUS_CODES = Object.keys(MESSAGE_STATUSES) as MessageStatus[];

/** Draft, submitted, authorised (its messages are queued), rejected, cancelled. */
export const BULK_STATUSES = ['DR', 'SB', 'AU', 'RJ', 'CN'] as const;
export type BulkStatus = (typeof BULK_STATUSES)[number];
export const BULK_STATUS_LABEL: Record<BulkStatus, string> = { DR: 'Draft', SB: 'Pending authorisation', AU: 'Sent out', RJ: 'Rejected', CN: 'Cancelled' };

/** Who a bulk message goes to: party type, state, or chosen parties. */
export interface BulkAudience { partyType: 'CUSTOMER' | 'VENDOR' | 'ALL'; stateId?: string | null; partyIds?: string[] }

export function bulkRefusal(b: { recipients: number; max: number }): string | null {
  if (!b.recipients) return 'Nobody in this audience can receive the message';
  return b.recipients > b.max ? `The audience has ${b.recipients} recipients; the company allows ${b.max} in one bulk message (Settings)` : null;
}
