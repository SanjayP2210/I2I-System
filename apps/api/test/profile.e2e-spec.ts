import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant, TestUser } from './helpers';

/** Profile page: any signed-in user changes their own password; other sessions end; no permission key needed. */
describe('Profile and password (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let u: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Profile Co');
    u = await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, [])], 'plain'); // no permissions at all
  });
  afterAll(() => t.close());

  const change = (token: string, body: object) => t.http().post('/api/v1/auth/password').set(bearer(token)).send(body);
  const login = (password: string) => t.http().post('/api/v1/auth/login').send({ tenant: co.code, username: u.username, password });

  it('refuses a wrong current password, a short one, and the same one', async () => {
    const s = await signIn(t, co.code, u);
    expect((await change(s.accessToken, { currentPassword: 'not-it-at-all', newPassword: 'Another-pass-1' })).body.code).toBe('WRONG_PASSWORD');
    expect((await change(s.accessToken, { currentPassword: u.password, newPassword: 'short' })).body.code).toBe('VALIDATION_FAILED');
    expect((await change(s.accessToken, { currentPassword: u.password, newPassword: u.password })).body.code).toBe('SAME_PASSWORD');
    expect((await login(u.password)).status).toBe(200);
  });

  it('changes it: the old password stops working, other sessions end, this one stays', async () => {
    const other = await signIn(t, co.code, u);
    const mine = await signIn(t, co.code, u);
    const next = `New-${u.password}`;
    const res = await change(mine.accessToken, { currentPassword: u.password, newPassword: next, refreshToken: mine.refreshToken });
    expect(res.status).toBe(200);
    expect((await login(u.password)).status).toBe(401);
    expect((await login(next)).status).toBe(200);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: other.refreshToken })).status).toBe(401);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: mine.refreshToken })).status).toBe(200);
    u.password = next;
  });

  it('is audited without any password', async () => {
    const row = await t.prisma.auditLog.findFirstOrThrow({ where: { tenantId: co.id, entityId: u.id, action: 'PASSWORD_CHANGE' } });
    expect(JSON.stringify(row)).not.toContain(u.password);
    expect(row.after).toMatchObject({ otherSessionsEnded: expect.any(Number) });
  });

  it('needs a signed-in user', async () => {
    expect((await t.http().post('/api/v1/auth/password').send({ currentPassword: 'x', newPassword: 'yyyyyyyy' })).status).toBe(401);
  });
});
