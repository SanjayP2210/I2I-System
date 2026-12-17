import { bearer, createTestApp, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

type Doc = Record<string, any>;

/**
 * Phase 6c: the email and GSP connections of a company. The states and the test buttons with the test providers, the SMTP
 * password stored encrypted and never shown, addresses that are not a public https name refused, rights and tenant
 * isolation. No test reaches an outside service: a real provider is only checked up to "not configured".
 */
describe('Email and GSP connections (6c, e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string; let other: string; let accounts: string;
  const api = (token: string) => {
    const H = { ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' };
    return { get: (p: string) => t.http().get(`/api/v1${p}`).set(H), post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H).send(b), put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H).send(b) };
  };
  const settings = async (change: (s: Doc) => object) => { const s = (await api(admin).get('/settings')).body; return api(admin).put('/settings', { ...change(s), rowVersion: s.rowVersion }); };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Connect Co');
    await t.prisma.branch.update({ where: { id: co.branchId }, data: { gstin: '24AAACS1234F1Z5' } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    const b = await makeTenant(t.prisma, 'Other Connect Co');
    other = (await signIn(t, b.code, b.admin)).accessToken;
  });
  afterAll(() => t.close());

  it('starts not configured, and says what is missing; needs Settings rights', async () => {
    const r = await api(admin).get('/settings/connections');
    expect(r.status).toBe(200);
    for (const k of ['email', 'sms', 'gsp']) expect(r.body[k].state).toBe('NOT_CONFIGURED');
    expect((await api(admin).post('/settings/connections/email/test')).body).toMatchObject({ ok: false, message: expect.stringContaining('No Email provider') });
    expect((await api(accounts).get('/settings/connections')).status).toBe(403);
    expect((await api(accounts).post('/settings/connections/gsp/test')).status).toBe(403);
  });

  it('test providers answer the test buttons, audited; a failing one says so', async () => {
    expect((await settings((s) => ({ messaging: { ...s.messaging, emailProvider: 'FAKE' }, gsp: { ...s.gsp, provider: 'FAKE' } }))).status).toBe(200);
    expect((await api(admin).post('/settings/connections/email/test')).body).toMatchObject({ ok: true });
    expect((await api(admin).post('/settings/connections/gsp/test')).body).toMatchObject({ ok: true });
    await settings((s) => ({ messaging: { ...s.messaging, emailProvider: 'FAKE_FAIL' }, gsp: { ...s.gsp, provider: 'FAKE_FAIL' } }));
    expect((await api(admin).post('/settings/connections/email/test')).body).toMatchObject({ ok: false, message: expect.stringContaining('not reachable') });
    expect((await api(admin).post('/settings/connections/gsp/test')).body.ok).toBe(false);
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'TEST_CONNECTION' } })).toBe(4);
  });

  it('the SMTP password is stored encrypted, never returned or audited, with rowVersion and per company', async () => {
    const secret = 'Sample-Pass-77';
    const saved = await api(admin).put('/settings/email-credentials', { password: secret, rowVersion: 0 });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ hasPassword: true, rowVersion: 1 });
    expect((await api(admin).put('/settings/email-credentials', { password: 'x1', rowVersion: 0 })).status).toBe(409);
    expect((await api(admin).put('/settings/email-credentials', { rowVersion: 1 })).status).toBe(400);
    const row = await t.prisma.emailCredential.findUniqueOrThrow({ where: { tenantId: co.id } });
    expect(row.secretEnc).toMatch(/^v1:/);
    expect(JSON.stringify([saved.body, row, await t.prisma.auditLog.findMany({ where: { tenantId: co.id } })])).not.toContain(secret);
    expect((await api(other).get('/settings/email-credentials')).body).toMatchObject({ hasPassword: false, rowVersion: 0 });
    expect((await api(accounts).put('/settings/email-credentials', { password: 'x', rowVersion: 1 })).status).toBe(403);
  });

  it('a real provider is ready once complete; a wrong server, port or address is refused', async () => {
    const smtp = await settings((s) => ({ messaging: { ...s.messaging, emailProvider: 'SMTP', emailFrom: 'erp@sample-works.com', smtpHost: 'mail.sample-works.com', smtpPort: 587, smtpSecurity: 'STARTTLS', smtpUsername: 'erp' } }));
    expect(smtp.status).toBe(200);
    expect((await api(admin).get('/settings/connections')).body.email).toMatchObject({ state: 'READY', provider: 'SMTP' });
    expect((await settings((s) => ({ messaging: { ...s.messaging, smtpPort: 5432 } }))).status).toBe(400);
    expect((await settings((s) => ({ messaging: { ...s.messaging, smtpHost: 'bad host/x' } }))).status).toBe(400);
    expect((await settings((s) => ({ messaging: { ...s.messaging, smsProvider: 'SMTP' } }))).status).toBe(400);
    for (const baseUrl of ['http://gsp.sample-gsp.com', 'https://127.0.0.1', 'https://localhost']) expect((await settings((s) => ({ gsp: { ...s.gsp, provider: 'HTTP', baseUrl } }))).body.fieldErrors[0].field).toBe('gsp.baseUrl');
    expect((await settings((s) => ({ gsp: { ...s.gsp, provider: 'HTTP', username: 'sample', baseUrl: 'https://gsp.sample-gsp.com' } }))).status).toBe(200);
    // Without credentials it stays not configured, and the test button makes no call.
    expect((await api(admin).post('/settings/connections/gsp/test')).body).toMatchObject({ ok: false, message: 'Enter the GSP password, client ID, client secret' });
  });
});
