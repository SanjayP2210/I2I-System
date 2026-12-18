import {
  addressFor, ALL_PERMISSIONS, bulkRefusal, DEFAULT_MESSAGING, defaultRolePermissions, fillTemplate, normalEmail, normalMobile, providerRefusal, recipientSkip, templateRefusal, templateVariables,
} from '@erp/shared';
import { FakeMessageAdapter, messageAdapterFor, MessageError } from './message.adapter';
import { MessageService } from './message.service';

/** Phase 5g rules and the sending job, with the fake provider only: nothing is ever sent. Invented sample data. */
describe('templates (5g)', () => {
  it('fills the known fields and refuses unknown or broken ones', () => {
    expect(templateVariables('Dear {{party_name}}, {{ company }} and {{party_name}}')).toEqual(['party_name', 'company']);
    expect(fillTemplate('Dear {{party_name}} from {{company}}', { party_name: 'Sample Co', company: 'Sample ERP' })).toBe('Dear Sample Co from Sample ERP');
    expect(templateRefusal({ channel: 'EMAIL', subject: 'Hi', body: 'Dear {{salary}}' })).toMatch(/Unknown field \{\{salary\}\}/);
    expect(templateRefusal({ channel: 'EMAIL', subject: 'Hi', body: 'Dear {{party_name}' })).toMatch(/not closed/);
  });
  it('an email needs a subject, an SMS has none and is short', () => {
    expect(templateRefusal({ channel: 'EMAIL', subject: ' ', body: 'x' })).toMatch(/subject/);
    expect(templateRefusal({ channel: 'SMS', subject: 'Hi', body: 'x' })).toMatch(/no subject/);
    expect(templateRefusal({ channel: 'SMS', body: 'x'.repeat(1001) })).toMatch(/at most 1000/);
    expect(templateRefusal({ channel: 'SMS', body: 'Hello {{party_name}}' })).toBeNull();
  });
});

describe('recipients (5g)', () => {
  it('addresses are made plain; bad ones are dropped', () => {
    expect(['+91 98765-43210', '098765 43210', '9876543210', '12345', null].map(normalMobile)).toEqual(['9876543210', '9876543210', '9876543210', null, null]);
    expect([normalEmail(' Buyer@Example.COM '), normalEmail('buyer@'), normalEmail('')]).toEqual(['buyer@example.com', null, null]);
    expect(addressFor('SMS', { email: 'a@b.co', phone: null })).toBeNull();
  });
  it('never an inactive party; promotional never to one that asked for none', () => {
    const p = { email: 'a@b.co', phone: null, noPromotions: true };
    expect(recipientSkip('EMAIL', 'PROMOTIONAL', p)).toMatch(/no promotional/);
    expect(recipientSkip('EMAIL', 'TRANSACTIONAL', p)).toBeNull();
    expect(recipientSkip('SMS', 'TRANSACTIONAL', p)).toMatch(/mobile/);
    expect(recipientSkip('EMAIL', 'TRANSACTIONAL', { ...p, isActive: false })).toMatch(/Inactive/);
  });
  it('a bulk message reaches somebody, within the company\'s limit', () => {
    expect(bulkRefusal({ recipients: 0, max: 10 })).toMatch(/Nobody/);
    expect(bulkRefusal({ recipients: 11, max: 10 })).toMatch(/allows 10/);
    expect(bulkRefusal({ recipients: 10, max: 10 })).toBeNull();
  });
});

describe('providers (5g)', () => {
  it('none chosen is refused; the test providers are refused in production, when queuing and when sending', () => {
    expect(providerRefusal('EMAIL', DEFAULT_MESSAGING, false)).toMatch(/No Email provider/);
    const s = { ...DEFAULT_MESSAGING, emailProvider: 'FAKE', smsProvider: 'OTHER' };
    expect(providerRefusal('EMAIL', s, false)).toBeNull();
    expect(providerRefusal('EMAIL', s, true)).toMatch(/not used in production/);
    expect(providerRefusal('SMS', s, false)).toMatch(/not available/);
    expect(() => messageAdapterFor('FAKE', undefined, 'production')).toThrow(/not used in production/);
    expect(() => messageAdapterFor('', undefined, 'test')).toThrow(/not available/);
    expect(messageAdapterFor('FAKE', undefined, 'test')).toBeInstanceOf(FakeMessageAdapter);
  });
});

describe('the sending job (5g)', () => {
  const message = { id: 'm1', tenantId: 't1', status: 'QUEUED', provider: 'FAKE', channel: 'EMAIL', address: 'a@b.co', subject: 'Hi', body: 'x', maxAttempts: 3, queuedBy: 'u1', template: null };
  const make = (m: object | null) => {
    const update = jest.fn().mockResolvedValue({});
    const prisma: Record<string, any> = { message: { findUnique: jest.fn().mockResolvedValue(m), update }, tenant: { findUniqueOrThrow: jest.fn().mockResolvedValue({ settings: {} }) }, $transaction: jest.fn((fn: (t: unknown) => unknown): unknown => fn(prisma)) };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    return { svc: new MessageService(prisma as never, audit as never, { start: jest.fn(), deadLetter: jest.fn().mockResolvedValue(undefined) } as never, { load: jest.fn().mockResolvedValue('') } as never), update, audit };
  };
  it('marks a sent message with its reference and time, audited', async () => {
    const { svc, update, audit } = make(message);
    await expect(svc.process('m1', 1)).resolves.toBe('DONE');
    expect(update).toHaveBeenCalledWith({ where: { id: 'm1', tenantId: 't1' }, data: expect.objectContaining({ status: 'SENT', attempts: 1, providerRef: expect.stringMatching(/^TEST-/), sentAt: expect.any(Date) }) });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SENT' }), expect.anything());
  });
  it('retries a failure that may pass, and fails it on the last attempt', async () => {
    const { svc, update, audit } = make({ ...message, provider: 'FAKE_FAIL' });
    await expect(svc.process('m1', 1)).resolves.toBe('RETRY');
    expect(update.mock.calls[0][0].data).not.toHaveProperty('status');
    await expect(svc.process('m1', 3)).resolves.toBe('DONE');
    expect(update.mock.calls[1][0].data).toMatchObject({ status: 'FAILED', attempts: 3 });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'SEND_FAILED' }), expect.anything());
  });
  it('a refused message fails at once; one no longer queued (cancelled, sent) is left alone', async () => {
    expect(new MessageError('x', false).retryable).toBe(false);
    const bad = make({ ...message, provider: 'GONE' });
    await expect(bad.svc.process('m1', 1)).resolves.toBe('DONE');
    expect(bad.update.mock.calls[0][0].data).toMatchObject({ status: 'FAILED' });
    const done = make({ ...message, status: 'CANCELLED' });
    await expect(done.svc.process('m1', 1)).resolves.toBe('DONE');
    expect(done.update).not.toHaveBeenCalled();
  });
});

it('keys (5g): Admin holds all; Sales writes and sends but does not approve bulk messages', () => {
  const keys = ['sys.message_template.create', 'sys.message.create', 'sys.bulk_message.approve'];
  for (const k of keys) expect(ALL_PERMISSIONS).toContain(k);
  expect(defaultRolePermissions('admin')).toEqual(expect.arrayContaining(keys));
  expect(defaultRolePermissions('sales')).toEqual(expect.arrayContaining(['sys.message_template.create', 'sys.message.create', 'sys.bulk_message.create']));
  expect(defaultRolePermissions('sales')).not.toContain('sys.bulk_message.approve');
});
