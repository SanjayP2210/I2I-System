import { createHash } from 'crypto';
import { Channel, isMessageProvider, MESSAGE_PROVIDERS, MessagingSettings } from '@erp/shared';
import { SmtpMessageAdapter, smtpConfigOf } from './smtp.adapter';
import { isStaging, STAGING_PROVIDER_REFUSAL } from '../common/runtime';

/**
 * The message adapter (5g): one interface for every email and SMS provider. A real provider is one more class behind
 * it. The adapter never puts a secret in what it returns or throws.
 */
export interface OutgoingMessage { id: string; channel: Channel; to: string; subject: string | null; body: string; from: string; fromName: string; dltTemplateId: string | null }
export interface SendResult { ref: string }

/** A failed send. `retryable`: the network or the provider failed and a later attempt may pass; false: it refused the message. */
export class MessageError extends Error {
  constructor(message: string, readonly retryable: boolean) { super(message); }
}

export interface MessageAdapter {
  send(m: OutgoingMessage): Promise<SendResult>;
  /** Reaches the provider and signs in, sends nothing (6c: the Test connection button). */
  testConnection(): Promise<void>;
}

/**
 * Test provider for development and the tests: answers at once and sends nothing (no network call). FAKE always
 * succeeds with a reference made from the message id; FAKE_FAIL always fails as if the provider were down.
 */
export class FakeMessageAdapter implements MessageAdapter {
  constructor(private readonly fail = false) {}
  async send(m: OutgoingMessage): Promise<SendResult> {
    if (this.fail) throw new MessageError('Provider not reachable (test provider FAKE_FAIL)', true);
    return { ref: `TEST-${createHash('sha256').update(m.id).digest('hex').slice(0, 16)}` };
  }
  async testConnection(): Promise<void> {
    if (this.fail) throw new MessageError('Provider not reachable (test provider FAKE_FAIL)', true);
  }
}

/** The adapter of a provider. Test providers are refused in production; an unknown one fails at once with a clear message. */
export function messageAdapterFor(provider: string, real?: { settings: MessagingSettings; password: string }, env = process.env.NODE_ENV): MessageAdapter {
  if (!isMessageProvider(provider)) throw new MessageError(`Message provider "${provider || '(none)'}" is not available: choose one in Settings`, false);
  // Staging (APP_ENV=staging): only the test providers, whatever the company chose.
  if (!MESSAGE_PROVIDERS[provider].test && isStaging()) throw new MessageError(STAGING_PROVIDER_REFUSAL, false);
  if (MESSAGE_PROVIDERS[provider].test && env === 'production' && !isStaging()) throw new MessageError(`${provider} is a test provider and is not used in production`, false);
  if (provider === 'SMTP') {
    if (!real) throw new MessageError('The mail settings are missing', false);
    return new SmtpMessageAdapter(smtpConfigOf(real.settings, real.password));
  }
  return new FakeMessageAdapter(provider === 'FAKE_FAIL');
}
