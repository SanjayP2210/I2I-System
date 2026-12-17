import { channelState, DEFAULT_MESSAGING, gspAddressOf, gspAddressRefusal, gspSettingsOf, gspState, messagingSettingsOf, providersFor, publicHttpsRefusal } from '@erp/shared';
import { MessageError } from '../communication/message.adapter';
import { mapSmtpError, MailTransport, SmtpMessageAdapter } from '../communication/smtp.adapter';
import { EinvoicePayload, GspCredentials, GspError } from './gsp.adapter';
import { failureOf, GspRequest, GspResponse, HttpGspAdapter, mapFailure, portalTime, STANDARD_PROFILE, TokenCache } from './http-gsp.adapter';

/** Phase 6c: the SMTP and GSP adapters against stand-in transports. No test opens a connection. Invented sample data. */
const IRN = 'ab12'.repeat(16);

describe('SMTP email adapter', () => {
  const config = { host: 'mail.sample-works.com', port: 587, security: 'STARTTLS' as const, username: 'erp', password: 'S3cret-sample' };
  const mail = { id: 'm-1', channel: 'EMAIL' as const, to: 'buyer@sample-buyer.com', subject: 'Sample subject', body: 'Sample body', from: 'erp@sample-works.com', fromName: 'Sample Works', dltTemplateId: null };
  const transport = (over: Partial<MailTransport> = {}) => {
    const t = { sendMail: jest.fn(async (m: { messageId: string }) => ({ messageId: m.messageId })), verify: jest.fn(async () => true), close: jest.fn(), ...over };
    return { t, factory: () => t as unknown as MailTransport };
  };

  it('sends the mail with a steady Message-ID, returns it as the reference and closes the connection', async () => {
    const { t, factory } = transport();
    expect(await new SmtpMessageAdapter(config, factory).send(mail)).toEqual({ ref: '<m-1@sample-works.com>' });
    expect(t.sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: { name: 'Sample Works', address: 'erp@sample-works.com' }, to: 'buyer@sample-buyer.com', subject: 'Sample subject', text: 'Sample body' }));
    expect(t.close).toHaveBeenCalled();
  });
  it('a test connection signs in and sends nothing', async () => {
    const { t, factory } = transport();
    await new SmtpMessageAdapter(config, factory).testConnection();
    expect(t.verify).toHaveBeenCalled();
    expect(t.sendMail).not.toHaveBeenCalled();
  });
  it('says which failures may pass, and never repeats the password', async () => {
    expect(mapSmtpError({ code: 'EAUTH', message: 'bad S3cret-sample' }, config.password)).toMatchObject({ retryable: false, message: expect.not.stringContaining('S3cret') });
    expect(mapSmtpError({ responseCode: 451, response: '451 try later' }, config.password)).toMatchObject({ retryable: true });
    expect(mapSmtpError({ responseCode: 550, response: '550 no such user S3cret-sample' }, config.password)).toMatchObject({ retryable: false, message: expect.stringContaining('***') });
    expect(mapSmtpError({ code: 'ETIMEDOUT' }, config.password)).toMatchObject({ retryable: true });
    const { t, factory } = transport({ sendMail: jest.fn(async () => { throw Object.assign(new Error('x'), { code: 'ECONNECTION' }); }) as never });
    await expect(new SmtpMessageAdapter(config, factory).send(mail)).rejects.toBeInstanceOf(MessageError);
    expect(t.close).toHaveBeenCalled();
  });
  it('refuses a message without a sender and an SMS', () => {
    const a = new SmtpMessageAdapter(config, transport().factory);
    expect(() => a.send({ ...mail, from: '' })).toThrow(/sender address/);
    expect(() => a.send({ ...mail, channel: 'SMS' })).toThrow(/email only/);
    expect(() => new SmtpMessageAdapter({ ...config, host: '' })).toThrow(/mail server is not set/);
  });
});

describe('GSP over HTTPS', () => {
  const s = gspSettingsOf({ provider: 'HTTP', username: 'sample-user', baseUrl: 'https://gsp.sample-gsp.com/', enabled: true });
  const creds: GspCredentials = { username: 'sample-user', password: 'Pw-sample', clientId: 'cid-sample', clientSecret: 'cs-sample' };
  const payload = { Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' }, DocDtls: { Typ: 'INV', No: 'INV/2627/0001', Dt: '05/08/2026' }, SellerDtls: { Gstin: '24AAACS1234F1Z5' }, BuyerDtls: { Gstin: '24BBBCS1234F1Z5', LglNm: 'Sample Buyer', Pos: '24' }, ItemList: [], ValDtls: { AssVal: 0, CgstVal: 0, SgstVal: 0, IgstVal: 0, RndOffAmt: 0, TotInvVal: 0 } } as EinvoicePayload;
  const token = { status: 200, body: { Status: 1, Data: { AuthToken: 'tok-1', expires_in: 3600 } } };
  const ok = { status: 200, body: { Status: 1, Data: JSON.stringify({ Irn: IRN, AckNo: 112010000001, AckDt: '2026-08-05 10:00:00', SignedQRCode: 'qr', EwbNo: 123456789012, EwbDt: '2026-08-05 10:00:00', EwbValidTill: '2026-08-06 23:59:00' }) } };
  const setup = (answers: GspResponse[], now = { t: 1_000_000 }) => {
    const sent: GspRequest[] = [];
    const transport = jest.fn(async (r: GspRequest) => { sent.push(r); const a = answers.shift(); if (!a) throw new Error('No answer left'); return a; });
    return { sent, now, a: new HttpGspAdapter('company-1', s, transport, new TokenCache(120_000, () => now.t), undefined, () => now.t) };
  };

  it('signs in once, keeps the token until shortly before it expires, and reads the IRN and e-way bill', async () => {
    const { a, sent, now } = setup([token, ok, ok, token, ok]);
    const r = await a.generateIrn(payload, creds);
    expect(r).toMatchObject({ irn: IRN, ackNo: '112010000001', ackDate: '2026-08-05T04:30:00.000Z', signedQr: 'qr', ewayNo: '123456789012' });
    expect(sent.map((x) => x.url)).toEqual(['https://gsp.sample-gsp.com/eivital/v1.04/auth', 'https://gsp.sample-gsp.com/eicore/v1.03/Invoice']);
    expect(sent[1].headers).toMatchObject({ AuthToken: 'tok-1', gstin: '24AAACS1234F1Z5' });
    await a.generateIrn(payload, creds);
    expect(sent).toHaveLength(3); // the same token
    now.t += 3_600_000;
    await a.generateIrn(payload, creds);
    expect(sent).toHaveLength(5); // signed in again
    expect(JSON.stringify(r.raw)).not.toMatch(/tok-1|Pw-sample|cs-sample/);
  });
  it('a token the GSP no longer takes is dropped, and the call repeated once', async () => {
    const { a, sent } = setup([token, { status: 200, body: { Status: 0, ErrorDetails: [{ ErrorCode: '1005', ErrorMessage: 'Invalid Token' }] } }, token, ok]);
    expect((await a.generateIrn(payload, creds)).irn).toBe(IRN);
    expect(sent).toHaveLength(4);
    const twice = setup([token, { status: 401, body: {} }, token, { status: 401, body: {} }]);
    await expect(twice.a.generateIrn(payload, creds)).rejects.toMatchObject({ retryable: false });
  });
  it('an invoice that already has its IRN (the first answer was lost) reads it back', async () => {
    const { a, sent } = setup([token, { status: 200, body: { Status: 0, ErrorDetails: [{ ErrorCode: '2150', ErrorMessage: 'Duplicate IRN' }], InfoDtls: [{ InfCd: 'DUPIRN', Desc: { Irn: IRN } }] } }, ok]);
    expect((await a.generateIrn(payload, creds)).irn).toBe(IRN);
    expect(sent[2]).toMatchObject({ method: 'GET', url: `https://gsp.sample-gsp.com/eicore/v1.03/Invoice/irn/${IRN}` });
  });
  it('maps errors: the data or the account refused is final, a portal that is down or busy is tried again', async () => {
    expect(mapFailure(200, { codes: ['2172'], message: '2172: For Intra-state transactions, IGST must be zero' })).toMatchObject({ retryable: false, answer: { status: 200, codes: ['2172'] } });
    expect(mapFailure(503, { codes: [], message: 'down' }).retryable).toBe(true);
    expect(mapFailure(429, { codes: [], message: 'slow' }).retryable).toBe(true);
    expect(mapFailure(403, { codes: [], message: 'no' })).toMatchObject({ retryable: false, message: expect.stringContaining('account') });
    expect(failureOf({ status: 200, body: { Status: '1', Data: {} } })).toBeNull();
    expect(failureOf({ status: 500, body: {} })?.message).toBe('The GSP answered 500');
    const { a } = setup([{ status: 200, body: { Status: 0, ErrorDetails: [{ ErrorCode: '3028', ErrorMessage: 'GSTIN is invalid' }] } }]);
    await expect(a.testConnection(creds, '24AAACS1234F1Z5')).rejects.toBeInstanceOf(GspError);
  });
  it('signing hook: every request passes through the profile before it leaves', async () => {
    const sent: GspRequest[] = [];
    const answers = [token, { status: 200, body: { Status: 1, Data: { Irn: IRN, CancelDate: '2026-08-05 11:00:00' } } }];
    const a = new HttpGspAdapter('company-1', s, async (r) => { sent.push(r); return answers.shift()!; }, new TokenCache(), { ...STANDARD_PROFILE, sign: (r, _c, t) => ({ ...r, headers: { ...r.headers, 'X-Signature': `signed:${t?.value ?? 'none'}` } }) });
    expect((await a.cancelIrn(IRN, 'Sample reason', creds, '24AAACS1234F1Z5')).cancelDate).toBe('2026-08-05T05:30:00.000Z');
    expect(sent.map((r) => r.headers['X-Signature'])).toEqual(['signed:none', 'signed:tok-1']);
    expect(JSON.parse(sent[1].body!)).toEqual({ Irn: IRN, CnlRsn: '4', CnlRem: 'Sample reason' });
  });
  it('an incomplete account or address is refused before any call; two calls at once sign in once', async () => {
    const { a, sent } = setup([]);
    await expect(a.generateIrn(payload, { ...creds, clientSecret: '' })).rejects.toThrow(/client secret/);
    expect(sent).toHaveLength(0);
    expect(() => new HttpGspAdapter('c', { ...s, baseUrl: '' })).toThrow(/web address/);
    const cache = new TokenCache();
    const signIn = jest.fn(async () => ({ value: 'x', expiresAt: Date.now() + 1e7 }));
    await Promise.all([cache.get('k', signIn), cache.get('k', signIn)]);
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(TokenCache.key('a', s, creds, 'g')).not.toBe(TokenCache.key('b', s, creds, 'g')); // never shared between companies
    expect(portalTime('05/08/2026 10:00:00')).toBe('2026-08-05T04:30:00.000Z');
  });
});

describe('Connection states (Settings)', () => {
  const none = { hasPassword: false, hasClientId: false, hasClientSecret: false };
  const all = { hasPassword: true, hasClientId: true, hasClientSecret: true };
  it('email: not configured says what is missing; a test provider is refused in production', () => {
    const smtp = messagingSettingsOf({ emailProvider: 'SMTP', smtpHost: 'mail.sample-works.com', emailFrom: 'erp@sample-works.com', smtpUsername: 'erp' });
    expect(channelState('EMAIL', DEFAULT_MESSAGING, false, false)).toMatchObject({ state: 'NOT_CONFIGURED', message: expect.stringContaining('No Email provider') });
    expect(channelState('EMAIL', { ...smtp, smtpHost: '' }, true, false).message).toMatch(/mail server/);
    expect(channelState('EMAIL', smtp, false, true).message).toMatch(/password/);
    expect(channelState('EMAIL', smtp, true, true).state).toBe('READY');
    expect(channelState('EMAIL', messagingSettingsOf({ emailProvider: 'FAKE' }), false, false).state).toBe('TEST');
    expect(channelState('EMAIL', messagingSettingsOf({ emailProvider: 'FAKE' }), false, true).state).toBe('NOT_CONFIGURED');
    expect(channelState('SMS', messagingSettingsOf({ smsProvider: 'SMTP' }), true, false).state).toBe('NOT_CONFIGURED');
    expect([providersFor('EMAIL').includes('SMTP'), providersFor('SMS').includes('SMTP')]).toEqual([true, false]);
  });
  it('GSP: address, username and each credential are asked for', () => {
    const http = gspSettingsOf({ provider: 'HTTP', username: 'u', baseUrl: 'https://gsp.sample-gsp.com' });
    expect(gspState(gspSettingsOf(undefined), none, false).message).toMatch(/No GSP is chosen/);
    expect(gspState({ ...http, baseUrl: '' }, all, true).message).toMatch(/web address/);
    expect(gspState(http, none, true).message).toBe('Enter the GSP password, client ID, client secret');
    expect(gspState(http, all, true)).toMatchObject({ state: 'READY', message: expect.stringContaining('turned off') });
    expect(gspState({ ...http, provider: 'FAKE' }, none, true).state).toBe('NOT_CONFIGURED');
  });
  it('only a public https name is taken as the GSP address, and paths stay on it', () => {
    for (const bad of ['http://gsp.sample-gsp.com', 'https://localhost', 'https://127.0.0.1', 'https://10.0.0.4/x', 'https://[::1]', 'https://db.internal', 'https://u:p@gsp.sample-gsp.com', 'nonsense']) expect([bad, publicHttpsRefusal(bad)]).not.toEqual([bad, null]);
    const at = { baseUrl: 'https://gsp.sample-gsp.com/api/', authPath: '/sign-in', generatePath: '', cancelPath: '' };
    expect(gspAddressRefusal(at)).toBeNull();
    expect([gspAddressOf(at, 'auth'), gspAddressOf(at, 'generate')]).toEqual(['https://gsp.sample-gsp.com/api/sign-in', 'https://gsp.sample-gsp.com/api/eicore/v1.03/Invoice']);
  });
});
