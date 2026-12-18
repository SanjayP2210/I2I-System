import { JwtService } from '@nestjs/jwt';
import { isRunName, runDatabaseName } from './e2e-db';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Access is decided per request from the database: deactivating a user, removing a role from them, or taking a
 * permission off their role is refused on the very next request with the same token. Refresh tokens rotate.
 */
describe('Sessions and per-request access (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let adminToken: string;

  const getUser = async (id: string) => (await t.http().get(`/api/v1/users/${id}`).set(bearer(adminToken))).body;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Sessions Co');
    adminToken = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  it('runs against its own run database, not the dev one or another run', async () => {
    const [{ db }] = await t.prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(db).toBe(runDatabaseName());
    expect(isRunName(db)).toBe(true);
  });

  it('issues a 15-minute access token that carries identity only', async () => {
    const res = await t.http().post('/api/v1/auth/login').send({ tenant: co.code, username: co.admin.username, password: co.admin.password });
    expect(res.status).toBe(200);
    expect(res.body.refreshToken).toEqual(expect.any(String));
    const claims = t.app.get(JwtService).decode(res.body.accessToken) as Record<string, unknown>;
    expect((claims.exp as number) - (claims.iat as number)).toBe(15 * 60);
    expect(Object.keys(claims).sort()).toEqual(['exp', 'iat', 'sub', 'tid', 'typ']);
  });

  it('refuses a deactivated user on the very next request, and their refresh token and login', async () => {
    const role = await makeRole(t.prisma, co.id, ['mst.party.view']);
    const u = await makeUser(t.prisma, co.id, [role]);
    const s = await signIn(t, co.code, u);
    expect((await t.http().get('/api/v1/masters/parties').set(bearer(s))).status).toBe(200);

    const before = await getUser(u.id);
    const deact = await t.http().put(`/api/v1/users/${u.id}`).set(bearer(adminToken)).send({ rowVersion: before.rowVersion, isActive: false });
    expect(deact.status).toBe(200);

    expect((await t.http().get('/api/v1/masters/parties').set(bearer(s))).status).toBe(401);
    expect((await t.http().get('/api/v1/auth/me').set(bearer(s))).status).toBe(401);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
    expect((await t.http().post('/api/v1/auth/login').send({ tenant: co.code, username: u.username, password: u.password })).status).toBe(401);
  });

  it('refuses a user on the very next request after a role is removed from them', async () => {
    const partyViewer = await makeRole(t.prisma, co.id, ['mst.party.view']);
    const itemViewer = await makeRole(t.prisma, co.id, ['mst.item.view']);
    const u = await makeUser(t.prisma, co.id, [partyViewer, itemViewer]);
    const s = await signIn(t, co.code, u);
    expect((await t.http().get('/api/v1/masters/parties').set(bearer(s))).status).toBe(200);

    const before = await getUser(u.id);
    const res = await t.http().put(`/api/v1/users/${u.id}`).set(bearer(adminToken)).send({ rowVersion: before.rowVersion, roleIds: [itemViewer] });
    expect(res.status).toBe(200);

    expect((await t.http().get('/api/v1/masters/parties').set(bearer(s))).status).toBe(403);
    expect((await t.http().get('/api/v1/masters/items').set(bearer(s))).status).toBe(200);
  });

  it('refuses a user on the very next request after their role loses the permission', async () => {
    const roleId = await makeRole(t.prisma, co.id, ['mst.ledger.view', 'mst.item.view'], { name: 'Ledger reader' });
    const u = await makeUser(t.prisma, co.id, [roleId]);
    const s = await signIn(t, co.code, u);
    expect((await t.http().get('/api/v1/masters/ledgers').set(bearer(s))).status).toBe(200);

    const role = (await t.http().get(`/api/v1/roles/${roleId}`).set(bearer(adminToken))).body;
    const res = await t.http().put(`/api/v1/roles/${roleId}`).set(bearer(adminToken))
      .send({ rowVersion: role.rowVersion, name: 'Ledger reader', permissions: ['mst.item.view'] });
    expect(res.status).toBe(200);

    expect((await t.http().get('/api/v1/masters/ledgers').set(bearer(s))).status).toBe(403);
  });

  it('refuses everyone in a company on the next request once the company is deactivated', async () => {
    const other = await makeTenant(t.prisma, 'Closing Co');
    const s = await signIn(t, other.code, other.admin);
    expect((await t.http().get('/api/v1/auth/me').set(bearer(s))).status).toBe(200);
    await t.prisma.tenant.update({ where: { id: other.id }, data: { isActive: false } });
    expect((await t.http().get('/api/v1/auth/me').set(bearer(s))).status).toBe(401);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it('rotates refresh tokens: the new pair works, the used token does not', async () => {
    const s = await signIn(t, co.code, co.admin);
    const r1 = await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);
    expect((await t.http().get('/api/v1/auth/me').set(bearer(r1.body.accessToken))).status).toBe(200);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken })).status).toBe(200);
  });

  it('sign-out ends the session: its refresh token stops working', async () => {
    const s = await signIn(t, co.code, co.admin);
    expect((await t.http().post('/api/v1/auth/logout').send({ refreshToken: s.refreshToken })).status).toBe(200);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it('a password reset ends the user\'s other sessions', async () => {
    const role = await makeRole(t.prisma, co.id, ['mst.party.view']);
    const u = await makeUser(t.prisma, co.id, [role]);
    const s = await signIn(t, co.code, u);
    const before = await getUser(u.id);
    const res = await t.http().put(`/api/v1/users/${u.id}`).set(bearer(adminToken)).send({ rowVersion: before.rowVersion, password: `New-${u.password}` });
    expect(res.status).toBe(200);
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);
  });

  it('rejects tokens that are not access tokens or are signed with another key', async () => {
    const jwt = t.app.get(JwtService);
    const noType = await jwt.signAsync({ sub: co.admin.id, tid: co.id });
    expect((await t.http().get('/api/v1/auth/me').set(bearer(noType))).status).toBe(401);
    const foreign = await jwt.signAsync({ sub: co.admin.id, tid: co.id, typ: 'access' }, { secret: 'x'.repeat(40) });
    expect((await t.http().get('/api/v1/auth/me').set(bearer(foreign))).status).toBe(401);
  });

  it('an administrator cannot deactivate their own account', async () => {
    const me = await getUser(co.admin.id);
    const res = await t.http().put(`/api/v1/users/${co.admin.id}`).set(bearer(adminToken)).send({ rowVersion: me.rowVersion, isActive: false });
    expect(res.status).toBe(400);
  });
  describe('a reused refresh token ends the session (6f2)', () => {
    const prior = process.env.REFRESH_REUSE_GRACE_SECONDS;
    afterEach(() => { if (prior === undefined) delete process.env.REFRESH_REUSE_GRACE_SECONDS; else process.env.REFRESH_REUSE_GRACE_SECONDS = prior; });
    const refresh = (refreshToken: string) => t.http().post('/api/v1/auth/refresh').send({ refreshToken });

    it('a retired token sent again after the grace time ends the whole session, even the newest token, and is audited without the token', async () => {
      process.env.REFRESH_REUSE_GRACE_SECONDS = '0';
      const role = await makeRole(t.prisma, co.id, ['mst.party.view']);
      const u = await makeUser(t.prisma, co.id, [role]);
      const s0 = await signIn(t, co.code, u);
      const r1 = await refresh(s0.refreshToken);
      expect(r1.status).toBe(200);
      const r2 = await refresh(r1.body.refreshToken);
      expect(r2.status).toBe(200);
      // The first token is two swaps old: still remembered, so its replay is recognised.
      expect((await refresh(s0.refreshToken)).status).toBe(401);
      // The thief's replay ended the session: the owner's newest token is dead too.
      expect((await refresh(r2.body.refreshToken)).status).toBe(401);
      const log = await t.prisma.auditLog.findFirst({ where: { tenantId: co.id, action: 'REFRESH_REUSE', userId: u.id } });
      expect(log).not.toBeNull();
      expect(JSON.stringify(log)).not.toContain(s0.refreshToken);
      // The user signs in again and gets a working session.
      const again = await signIn(t, co.code, u);
      expect((await refresh(again.refreshToken)).status).toBe(200);
    });

    it('inside the grace time (two tabs refreshing together) the replay is refused but the session lives', async () => {
      process.env.REFRESH_REUSE_GRACE_SECONDS = '600';
      const role = await makeRole(t.prisma, co.id, ['mst.party.view']);
      const u = await makeUser(t.prisma, co.id, [role]);
      const s0 = await signIn(t, co.code, u);
      const r1 = await refresh(s0.refreshToken);
      expect(r1.status).toBe(200);
      expect((await refresh(s0.refreshToken)).status).toBe(401);
      expect((await refresh(r1.body.refreshToken)).status).toBe(200);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'REFRESH_REUSE', userId: u.id } })).toBe(0);
    });

    it('an unknown token ends nothing and writes no audit row', async () => {
      process.env.REFRESH_REUSE_GRACE_SECONDS = '0';
      const before = await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'REFRESH_REUSE' } });
      expect((await refresh('not-a-token-that-was-ever-issued-0123456789')).status).toBe(401);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'REFRESH_REUSE' } })).toBe(before);
    });
  });
});
