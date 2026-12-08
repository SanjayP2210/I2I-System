import { JwtService } from '@nestjs/jwt';
import { e2eDatabaseName } from './e2e-db';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Access is decided per request from the database: deactivating a user, removing a role from them, or taking a
 * permission off their role is refused on the very next request with the same token. Refresh tokens rotate.
 */
describe('Sessions and per-request access (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let adminToken: string;

  const getUser = async (id: string) => (await t.http().get('/api/v1/users').set(bearer(adminToken))).body.find((u: { id: string }) => u.id === id);

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Sessions Co');
    adminToken = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  it('runs against the e2e database, not the dev one', async () => {
    const [{ db }] = await t.prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(db).toBe(e2eDatabaseName());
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

    const role = (await t.http().get('/api/v1/roles').set(bearer(adminToken))).body.find((r: { id: string }) => r.id === roleId);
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
});
