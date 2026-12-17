import { createTransport } from 'nodemailer';
import { MessagingSettings } from '@erp/shared';
import { MessageAdapter, MessageError, OutgoingMessage, SendResult } from './message.adapter';

export interface SmtpConfig { host: string; port: number; security: 'STARTTLS' | 'TLS'; username: string; password: string }
export const smtpConfigOf = (s: MessagingSettings, password: string): SmtpConfig => ({ host: s.smtpHost.trim(), port: s.smtpPort, security: s.smtpSecurity, username: s.smtpUsername.trim(), password });

/** What the adapter needs of a mail transport: nodemailer's, or a stand-in in the tests (no test sends a mail). */
export interface MailTransport {
  sendMail(m: { from: { name: string; address: string }; to: string; subject: string; text: string; messageId: string; headers: Record<string, string> }): Promise<{ messageId?: string; rejected?: unknown[] }>;
  verify(): Promise<unknown>;
  close(): void;
}
export type TransportFactory = (c: SmtpConfig) => MailTransport;
/** Encryption is never optional: TLS from the first byte, or STARTTLS that must succeed. The server's certificate is checked. */
export const nodemailerTransport: TransportFactory = (c) => createTransport({
  host: c.host, port: c.port, secure: c.security === 'TLS', requireTLS: c.security === 'STARTTLS', auth: c.username ? { user: c.username, pass: c.password } : undefined,
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000, disableFileAccess: true, disableUrlAccess: true, tls: { minVersion: 'TLSv1.2' },
}) as unknown as MailTransport;

const NETWORK = new Set(['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND']);

/**
 * A mail failure as the job sees it. A temporary answer (4xx) or a network problem may pass later; a refused sign-in,
 * address or message (5xx) will not. Never the server's own text with the password in it.
 */
export function mapSmtpError(e: unknown, password: string): MessageError {
  const err = (e ?? {}) as { code?: string; responseCode?: number; response?: string; message?: string };
  const clean = (t: string) => (password.length >= 3 ? t.split(password).join('***') : t).replace(/\s+/g, ' ').slice(0, 300);
  if (err.code === 'EAUTH') return new MessageError('The mail server refused the sign-in: check the username and password in Settings', false);
  if (err.responseCode) return new MessageError(`The mail server refused the message (${err.responseCode}): ${clean(err.response ?? err.message ?? '')}`, err.responseCode < 500);
  if (err.code && NETWORK.has(err.code)) return new MessageError(`The mail server could not be reached (${err.code}): check the host, port and security in Settings`, true);
  return new MessageError(`The mail was not sent: ${clean(err.message ?? 'unknown error')}`, err.code !== 'EENVELOPE');
}

/**
 * Email through the company's own SMTP server (6c). SENT means the server accepted the message for delivery; a later bounce
 * comes to the sender's mailbox and is not read by the ERP. The Message-ID is made from the message's id, so a repeat
 * after a lost answer is recognisable as the same mail.
 */
export class SmtpMessageAdapter implements MessageAdapter {
  constructor(private readonly c: SmtpConfig, private readonly factory: TransportFactory = nodemailerTransport) {
    if (!c.host) throw new MessageError('The mail server is not set: enter it in Settings', false);
  }

  private async with<T>(run: (t: MailTransport) => Promise<T>): Promise<T> {
    const t = this.factory(this.c);
    try { return await run(t); } catch (e) { throw e instanceof MessageError ? e : mapSmtpError(e, this.c.password); } finally { t.close(); }
  }

  send(m: OutgoingMessage): Promise<SendResult> {
    if (m.channel !== 'EMAIL') throw new MessageError('SMTP sends email only', false);
    if (!m.from) throw new MessageError('The sender address is not set: enter it in Settings', false);
    const messageId = `<${m.id}@${m.from.split('@')[1]}>`;
    return this.with(async (t) => {
      const r = await t.sendMail({ from: { name: m.fromName, address: m.from }, to: m.to, subject: m.subject ?? '', text: m.body, messageId, headers: { 'X-ERP-Message-Id': m.id } });
      if (r.rejected?.length) throw new MessageError('The mail server refused the address', false);
      return { ref: (r.messageId ?? messageId).slice(0, 200) };
    });
  }

  /** Connects and signs in, sends nothing: the Test connection button. */
  async testConnection(): Promise<void> { await this.with((t) => t.verify()); }
}
