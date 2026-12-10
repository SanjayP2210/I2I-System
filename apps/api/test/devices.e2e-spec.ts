import { bearer, createTestApp, makeTenant, makeUser, TestApp, TestTenant, TestUser } from './helpers';

/**
 * Registered Devices (05_ROLES_PERMISSIONS): with the company setting on, a sign-in from a new device waits for an
 * Admin; Admins and a new company's first sign-in are exempt; a blocked device is refused on its next request;
 * every decision is audited; tenant isolation and stale saves.
 */
describe('Registered Devices (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let clerk: TestUser;

  const login = (c: TestTenant, u: TestUser, deviceId?: string) =>
    t.http().post('/api/v1/auth/login').set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120').send({ tenant: c.code, username: u.username, password: u.password, ...(deviceId ? { deviceId } : {}) });
  const setRule = async (c: TestTenant, on: boolean) => {
    const cur = (await t.prisma.tenant.findUniqueOrThrow({ where: { id: c.id } })).settings as object;
    await t.prisma.tenant.update({ where: { id: c.id }, data: { settings: { ...cur, deviceApprovalRequired: on } } });
  };
  const deviceOf = (c: TestTenant, u: TestUser) => t.prisma.device.findFirstOrThrow({ where: { tenantId: c.id, user: { username: u.username } } });
  const post = (path: string, body: object, token = admin) => t.http().post(`/api/v1/devices${path}`).set(bearer(token)).send(body);

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Devices Co');
    clerk = await makeUser(t.prisma, co.id, [co.roles.sales], 'clerk');
    await setRule(co, true);
    const res = await login(co, co.admin, 'admin-laptop-0001');
    expect(res.status).toBe(200); // Admin is exempt
    admin = res.body.accessToken;
  });
  afterAll(() => t.close());

  it('holds a new device of an ordinary user until an Admin approves it; the request and the decision are audited', async () => {
    const held = await login(co, clerk, 'clerk-desktop-0001');
    expect(held.status).toBe(403);
    expect(held.body.code).toBe('DEVICE_PENDING');
    const d = await deviceOf(co, clerk);
    expect(d).toMatchObject({ status: 'REQUESTED', name: 'Chrome on Windows' });
    expect((await login(co, clerk, 'clerk-desktop-0001')).body.code).toBe('DEVICE_PENDING'); // still held, no second request row
    expect(await t.prisma.device.count({ where: { tenantId: co.id, userId: d.userId } })).toBe(1);

    const list = await t.http().get('/api/v1/devices?status=REQUESTED').set(bearer(admin));
    expect(list.body).toMatchObject({ total: 1, page: 1 });
    const ok = await post(`/${d.id}/approve`, { rowVersion: d.rowVersion });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('APPROVED');
    expect((await login(co, clerk, 'clerk-desktop-0001')).status).toBe(200);

    const audit = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entity: 'device', entityId: d.id } });
    expect(audit.map((a) => a.action).sort()).toEqual(['DEVICE_APPROVE', 'DEVICE_REQUEST']);
  });

  it('refuses a sign-in that names no device while approval is on (Admins excepted)', async () => {
    expect((await login(co, clerk)).body.code).toBe('DEVICE_ID_REQUIRED');
    expect((await login(co, co.admin)).status).toBe(200);
  });

  it('a blocked device is refused on its next request, cannot refresh and cannot sign in again', async () => {
    const s = await login(co, clerk, 'clerk-desktop-0001');
    expect(s.status).toBe(200);
    expect((await t.http().get('/api/v1/auth/me').set(bearer(s.body.accessToken))).status).toBe(200);
    const d = await deviceOf(co, clerk);
    const blocked = await post(`/${d.id}/block`, { rowVersion: d.rowVersion, reason: 'Lost laptop' });
    expect(blocked.status).toBe(200);
    const next = await t.http().get('/api/v1/auth/me').set(bearer(s.body.accessToken));
    expect(next.status).toBe(401);
    expect(next.body.code).toBe('DEVICE_BLOCKED');
    expect((await t.http().post('/api/v1/auth/refresh').send({ refreshToken: s.body.refreshToken })).status).toBe(401);
    expect((await login(co, clerk, 'clerk-desktop-0001')).body.code).toBe('DEVICE_BLOCKED');
    const audit = await t.prisma.auditLog.findFirst({ where: { tenantId: co.id, entityId: d.id, action: 'DEVICE_BLOCK' } });
    expect(audit?.reason).toBe('Lost laptop');
  });

  it('an Admin cannot block their own device', async () => {
    const d = await deviceOf(co, co.admin);
    expect((await post(`/${d.id}/block`, { rowVersion: d.rowVersion })).body.code).toBe('OWN_DEVICE');
  });

  it('users see their own devices on the Profile page', async () => {
    const s = await login(co, co.admin, 'admin-laptop-0001');
    const mine = await t.http().get('/api/v1/auth/devices').set(bearer(s.body.accessToken));
    expect(mine.status).toBe(200);
    expect(mine.body.items.map((d: { user: { username: string } }) => d.user.username)).toEqual([co.admin.username]);
  });

  it('a stale rename gets 409 and changes nothing', async () => {
    const d = await deviceOf(co, co.admin);
    const put = (name: string) => t.http().put(`/api/v1/devices/${d.id}`).set(bearer(admin)).send({ name, rowVersion: d.rowVersion });
    expect((await put('Office laptop')).status).toBe(200);
    const stale = await put('Home laptop');
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    expect((await deviceOf(co, co.admin)).name).toBe('Office laptop');
  });

  it('the first sign-in of a new company is exempt; with the setting off (default) devices are approved at once', async () => {
    const fresh = await makeTenant(t.prisma, 'Fresh Devices Co');
    const user = await makeUser(t.prisma, fresh.id, [fresh.roles.sales], 'first');
    await setRule(fresh, true);
    expect((await login(fresh, user, 'first-device-0001')).status).toBe(200);
    const off = await makeTenant(t.prisma, 'Off Devices Co');
    const u2 = await makeUser(t.prisma, off.id, [off.roles.sales], 'off');
    expect((await login(off, u2, 'off-device-0001')).status).toBe(200);
    expect((await login(off, u2)).status).toBe(200); // no device id needed while off
    expect((await deviceOf(off, u2)).status).toBe('APPROVED');
  });

  it('keeps each company\'s devices to itself', async () => {
    const other = await makeTenant(t.prisma, 'Other Devices Co');
    const otherAdmin = (await login(other, other.admin, 'other-admin-0001')).body.accessToken;
    const d = await deviceOf(co, clerk);
    expect((await t.http().get(`/api/v1/devices/${d.id}`).set(bearer(otherAdmin))).status).toBe(404);
    expect((await post(`/${d.id}/approve`, { rowVersion: d.rowVersion }, otherAdmin)).status).toBe(404);
    expect((await t.http().put(`/api/v1/devices/${d.id}`).set(bearer(otherAdmin)).send({ name: 'x', rowVersion: d.rowVersion })).status).toBe(404);
    const list = await t.http().get('/api/v1/devices').set(bearer(otherAdmin));
    expect(list.body.items.every((x: { tenantId: string }) => x.tenantId === other.id)).toBe(true);
    expect((await deviceOf(co, clerk)).status).toBe('BLOCKED');
  });
});
