import { randomBytes } from 'crypto';
import { einvoiceRequired, einvoiceRetryOperation, einvoiceRetryRefusal, gspSettingsOf, irnCancelRefusal, jobAfterFailure } from '@erp/shared';
import { EinvoicePayload, FakeGspAdapter, gspAdapterFor, GspError, safeError } from './gsp.adapter';
import { JobQueue, redisOptions } from './job-queue';
import { open, seal, SecretBoxError, secretKey } from './secret-box';

/** Slice 2d-2: the GSP adapter, credential encryption and the e-invoice job rules (sample data only). */
const payload = (over: Partial<EinvoicePayload> = {}): EinvoicePayload => ({
  Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' }, DocDtls: { Typ: 'INV', No: 'INV/2627/0001', Dt: '20/07/2026' },
  SellerDtls: { Gstin: '24AAACS1234F1Z5' }, BuyerDtls: { Gstin: '24AABCS9999K1Z1', LglNm: 'Sample Buyer', Pos: '24' },
  ItemList: [{ SlNo: '1', HsnCd: '84137010', Qty: 1, UnitPrice: 100, AssAmt: 100, GstRt: 18, IgstAmt: 0, CgstAmt: 9, SgstAmt: 9, TotItemVal: 118 }],
  ValDtls: { AssVal: 100, CgstVal: 9, SgstVal: 9, IgstVal: 0, RndOffAmt: 0, TotInvVal: 118 }, ...over,
});

describe('Secret box (GSP credentials at rest)', () => {
  const key = randomBytes(32);
  it('seals and opens; the sealed text does not contain the secret', () => {
    const sealed = seal('sample-password', key);
    expect(sealed).not.toContain('sample-password');
    expect(sealed.startsWith('v1:')).toBe(true);
    expect(open(sealed, key)).toBe('sample-password');
    expect(seal('sample-password', key)).not.toBe(sealed); // a new IV every time
  });
  it('refuses a wrong key, a changed value and a missing or short key', () => {
    const sealed = seal('x', key);
    expect(() => open(sealed, randomBytes(32))).toThrow(SecretBoxError);
    const parts = sealed.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');
    expect(() => open(parts.join(':'), key)).toThrow(SecretBoxError);
    expect(() => secretKey('')).toThrow('GSP_CREDENTIALS_KEY is not set');
    expect(() => secretKey('abcd')).toThrow('32 bytes');
    expect(secretKey(key.toString('hex'))).toEqual(key);
    expect(secretKey(key.toString('base64'))).toEqual(key);
  });
});

describe('GSP adapter', () => {
  it('FAKE gives an IRN, acknowledgement and signed QR, and an e-way bill only with transport details', async () => {
    const a = gspAdapterFor('FAKE', undefined, 'test');
    const r = await a.generateIrn(payload(), { username: 'u', password: 'p', clientId: 'c', clientSecret: 's' });
    expect(r.irn).toMatch(/^[0-9a-f]{64}$/);
    expect(r.ackNo).toMatch(/^\d{15}$/);
    expect(JSON.parse(Buffer.from(r.signedQr, 'base64').toString())).toMatchObject({ DocNo: 'INV/2627/0001', Irn: r.irn });
    expect(r.ewayNo).toBeUndefined();
    const withEwb = await a.generateIrn(payload({ EwbDtls: { VehNo: 'GJ01AB1234' } }), { username: '', password: '', clientId: '', clientSecret: '' });
    expect(withEwb.ewayNo).toMatch(/^\d{12}$/);
    expect(withEwb.irn).toBe(r.irn); // same seller, number and date: same IRN
    expect(new Date(withEwb.ewayValidUntil!).getTime()).toBeGreaterThan(new Date(withEwb.ewayDate!).getTime());
  });
  it('FAKE refuses a buyer without GSTIN for good (not retryable); FAKE_FAIL fails as if the GSP were down (retryable)', async () => {
    const creds = { username: '', password: '', clientId: '', clientSecret: '' };
    await expect(new FakeGspAdapter().generateIrn(payload({ BuyerDtls: { Gstin: '', LglNm: 'B2C', Pos: '24' } }), creds)).rejects.toMatchObject({ retryable: false });
    await expect(gspAdapterFor('FAKE_FAIL', undefined, 'test').generateIrn(payload(), creds)).rejects.toMatchObject({ retryable: true });
    await expect(gspAdapterFor('FAKE_FAIL', undefined, 'test').cancelIrn('x', 'r', creds)).rejects.toBeInstanceOf(GspError);
    expect((await gspAdapterFor('FAKE', undefined, 'test').cancelIrn('abc', 'Wrong entry', creds)).cancelDate).toBeTruthy();
  });
  it('refuses an unknown provider, and the test providers in production', () => {
    expect(() => gspAdapterFor('', undefined, 'test')).toThrow('is not available');
    expect(() => gspAdapterFor('SOMEGSP', undefined, 'test')).toThrow(GspError);
    expect(() => gspAdapterFor('FAKE', undefined, 'production')).toThrow('not used in production');
  });
  it('error messages never carry the credentials', () => {
    const creds = { password: 'Secret#123', clientSecret: 'cs-998877', clientId: 'cid-1' };
    expect(safeError(new Error('auth failed for Secret#123 with cs-998877 and cid-1'), creds)).toBe('auth failed for *** with *** and ***');
    expect(safeError('x'.repeat(900))).toHaveLength(500);
  });
});

describe('E-invoice job rules', () => {
  it('an IRN is needed only for a GSP that is on, with a provider, for a GST-registered buyer', () => {
    const on = gspSettingsOf({ enabled: true, provider: 'FAKE' });
    expect(einvoiceRequired(on, '24AABCS9999K1Z1')).toBe(true);
    expect(einvoiceRequired(on, null)).toBe(false);
    expect(einvoiceRequired(on, '  ')).toBe(false);
    expect(einvoiceRequired({ ...on, enabled: false }, '24AABCS9999K1Z1')).toBe(false);
    expect(einvoiceRequired({ ...on, provider: '' }, '24AABCS9999K1Z1')).toBe(false);
  });
  it('settings default to 3 attempts and a 24-hour cancel window; a company value wins', () => {
    expect(gspSettingsOf(undefined)).toMatchObject({ maxAttempts: 3, irnCancelHours: 24, enabled: false });
    expect(gspSettingsOf({ maxAttempts: 5 })).toMatchObject({ maxAttempts: 5, irnCancelHours: 24 });
  });
  it('retries a failure that may pass while attempts remain; fails at once when the GSP refused the data', () => {
    expect(jobAfterFailure(1, 3, true)).toBe('RETRY');
    expect(jobAfterFailure(2, 3, true)).toBe('RETRY');
    expect(jobAfterFailure(3, 3, true)).toBe('FAILED');
    expect(jobAfterFailure(1, 3, false)).toBe('FAILED');
    expect(jobAfterFailure(1, 1, true)).toBe('FAILED');
  });
  it('a retry is allowed only for a failed job: generate for an issued invoice, cancel after a failed cancel', () => {
    expect(einvoiceRetryOperation('AU', 'FAILED')).toBe('GENERATE');
    expect(einvoiceRetryOperation('CN', 'FAILED')).toBeNull();
    expect(einvoiceRetryOperation('CN', 'CANCEL_FAILED')).toBe('CANCEL');
    for (const s of ['NOT_REQUIRED', 'PENDING', 'GENERATED', 'CANCEL_PENDING', 'CANCELLED'] as const) expect(einvoiceRetryRefusal('AU', s)).toMatch('only a failed job');
    expect(einvoiceRetryRefusal('AU', 'FAILED')).toBeNull();
  });
  it('an IRN is cancelled only within the window', () => {
    const at = new Date('2026-07-20T10:00:00Z');
    expect(irnCancelRefusal(at, new Date('2026-07-21T09:59:00Z'), 24)).toBeNull();
    expect(irnCancelRefusal(at, new Date('2026-07-21T10:01:00Z'), 24)).toMatch('more than 24 hours');
    expect(irnCancelRefusal(at, new Date('2026-07-20T13:00:00Z'), 2)).toMatch('more than 2 hours');
  });
});

describe('Job queue (no Redis: in-process with the same attempts)', () => {
  const env = { ...process.env };
  beforeAll(() => { delete process.env.REDIS_URL; process.env.GSP_RETRY_DELAY_MS = '1'; });
  afterAll(() => { process.env = env; });
  const settle = (q: JobQueue) => q.onModuleDestroy().catch(() => undefined);
  const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); };

  it('runs the handler until it reports DONE, at most maxAttempts times', async () => {
    const q = new JobQueue();
    expect(q.mode).toBe('inline');
    const calls: number[] = [];
    q.start('t', async (_id, attempt) => { calls.push(attempt); return attempt < 2 ? 'RETRY' : 'DONE'; });
    await q.add('job-1', 5);
    await until(() => calls.length >= 2);
    expect(calls).toEqual([1, 2]);
    const capped: number[] = [];
    const q2 = new JobQueue();
    q2.start('t', async (_id, attempt) => { capped.push(attempt); return 'RETRY'; });
    await q2.add('job-2', 3);
    await until(() => capped.length >= 3);
    await new Promise((r) => setTimeout(r, 30));
    expect(capped).toEqual([1, 2, 3]);
    await settle(q);
    await settle(q2);
  });
  it('refuses a job before the handler is registered; reads REDIS_URL with password and database', async () => {
    await expect(new JobQueue().add('x', 1)).rejects.toThrow('not started');
    expect(redisOptions('redis://:s3cret@cache.local:6380/2')).toMatchObject({ host: 'cache.local', port: 6380, password: 's3cret', db: 2, maxRetriesPerRequest: null });
    expect(redisOptions('redis://localhost')).toMatchObject({ port: 6379, db: 0 });
  });
});
