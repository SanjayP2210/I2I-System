import { createHash } from 'crypto';
import { Channel, isMessageProvider, MESSAGE_PROVIDERS } from '@erp/shared';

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

export interface MessageAdapter { send(m: OutgoingMessage): Promise<SendResult> }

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
}

/** The adapter of a provider. Test providers are refused in production; an unknown one fails at once with a clear message. */
export function messageAdapterFor(provider: string, env = process.env.NODE_ENV): MessageAdapter {
  if (!isMessageProvider(provider)) throw new MessageError(`Message provider "${provider || '(none)'}" is not available: choose one in Settings`, false);
  if (MESSAGE_PROVIDERS[provider].test && env === 'production') throw new MessageError(`${provider} is a test provider and is not used in production`, false);
  return new FakeMessageAdapter(provider === 'FAKE_FAIL');
}
