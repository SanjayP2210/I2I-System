import { ALL_PERMISSIONS, ROLE_KEYS } from '@erp/shared';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Role Master rules (05_ROLES_PERMISSIONS, 01_DECISIONS #25 to #27): every company has the 12 seeded roles; Admin is the
 * role key `admin` and is edited like any role, except that it keeps Role Master: Edit and Users: Edit; any action
 * includes View; and the company never has zero active Admins.
 */
describe('Roles and Admins (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;

  const rolePerms = async (roleId: string) =>
    (await t.prisma.rolePermission.findMany({ where: { roleId }, select: { permission: true } })).map((p) => p.permission).sort();
  const roleVersion = async (roleId: string) => (await t.prisma.role.findUniqueOrThrow({ where: { id: roleId } })).rowVersion;
  const userVersion = async (userId: string) => (await t.prisma.user.findUniqueOrThrow({ where: { id: userId } })).rowVersion;
  const putRole = async (token: string, roleId: string, name: string, permissions: string[]) =>
    t.http().put(`/api/v1/roles/${roleId}`).set(bearer(token)).send({ rowVersion: await roleVersion(roleId), name, permissions });

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Roles Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  it('a new company has the 12 seeded roles with their keys; Admin holds every key in the catalog', async () => {
    const res = await t.http().get('/api/v1/roles?pageSize=100').set(bearer(admin));
    expect(res.status).toBe(200);
    const seeded = res.body.items.filter((r: { key: string | null }) => r.key);
    expect(seeded.map((r: { key: string }) => r.key).sort()).toEqual([...ROLE_KEYS].sort());
    expect(seeded.every((r: { isSystem: boolean }) => r.isSystem)).toBe(true);
    expect(await rolePerms(co.roles.admin)).toEqual([...ALL_PERMISSIONS].sort());
  });

  it('Admin has no bypass: a right taken off the Admin role is refused on the very next request', async () => {
    expect((await t.http().get('/api/v1/masters/parties').set(bearer(admin))).status).toBe(200);
    const withoutParties = ALL_PERMISSIONS.filter((k) => !k.startsWith('mst.party.'));
    expect((await putRole(admin, co.roles.admin, 'Admin', withoutParties)).status).toBe(200);
    expect((await t.http().get('/api/v1/masters/parties').set(bearer(admin))).status).toBe(403);
    // Put it back for the other tests.
    expect((await putRole(admin, co.roles.admin, 'Admin', [...ALL_PERMISSIONS])).status).toBe(200);
    expect((await t.http().get('/api/v1/masters/parties').set(bearer(admin))).status).toBe(200);
  });

  it('the Admin role cannot lose Role Master: Edit or Users: Edit', async () => {
    const before = await rolePerms(co.roles.admin);
    for (const locked of ['sys.role.edit', 'sys.user.edit']) {
      const res = await putRole(admin, co.roles.admin, 'Admin', ALL_PERMISSIONS.filter((k) => k !== locked));
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/always keeps/);
    }
    expect(await rolePerms(co.roles.admin)).toEqual(before);
  });

  it('any action includes View: the server stores the View of every screen a role acts on', async () => {
    const created = await t.http().post('/api/v1/roles').set(bearer(admin)).send({ name: 'Item editor', permissions: ['mst.item.edit'] });
    expect(created.status).toBe(201);
    expect(await rolePerms(created.body.id)).toEqual(['mst.item.edit', 'mst.item.view']);
    // So the Admin role keeping the two locked keys also keeps Role Master and Users open.
    const res = await putRole(admin, co.roles.admin, 'Admin', ['sys.role.edit', 'sys.user.edit']);
    expect(res.status).toBe(200);
    expect(await rolePerms(co.roles.admin)).toEqual(['sys.role.edit', 'sys.role.view', 'sys.user.edit', 'sys.user.view']);
    expect((await t.http().get('/api/v1/roles').set(bearer(admin))).status).toBe(200);
    expect((await putRole(admin, co.roles.admin, 'Admin', [...ALL_PERMISSIONS])).status).toBe(200);
  });

  it('seeded roles can be edited and renamed, but not deleted', async () => {
    const res = await putRole(admin, co.roles.sales, 'Sales team', ['sal.quotation.create', 'mst.party.view']);
    expect(res.status).toBe(200);
    const role = await t.prisma.role.findUniqueOrThrow({ where: { id: co.roles.sales } });
    expect(role.name).toBe('Sales team');
    expect(role.key).toBe('sales');
    expect((await t.http().delete(`/api/v1/roles/${co.roles.sales}`).set(bearer(admin))).status).toBe(400);
  });

  it('old and unknown permission keys are refused', async () => {
    for (const key of ['acc.invoice.view', 'sys.roles.view', 'mst.party.delete']) {
      const res = await t.http().post('/api/v1/roles').set(bearer(admin)).send({ name: `Old ${key}`, permissions: [key] });
      expect(res.status).toBe(400);
    }
  });

  describe('never zero active Admins', () => {
    let co2: TestTenant;
    let manager: string; // may edit users, is not an Admin

    beforeAll(async () => {
      co2 = await makeTenant(t.prisma, 'Single Admin Co');
      const userManager = await makeRole(t.prisma, co2.id, ['sys.user.view', 'sys.user.edit'], { name: 'User manager' });
      manager = (await signIn(t, co2.code, await makeUser(t.prisma, co2.id, [userManager], 'manager'))).accessToken;
    });

    const putUser = async (userId: string, body: object) =>
      t.http().put(`/api/v1/users/${userId}`).set(bearer(manager)).send({ rowVersion: await userVersion(userId), ...body });
    const isActiveAdmin = async (userId: string) => {
      const u = await t.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: { include: { role: true } } } });
      return u.isActive && u.roles.some((r) => r.role.key === 'admin');
    };

    it('the only Admin cannot be deactivated', async () => {
      const res = await putUser(co2.admin.id, { isActive: false });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/at least one active user with the Admin role/);
      expect(await isActiveAdmin(co2.admin.id)).toBe(true);
    });

    it('the only Admin cannot lose the Admin role', async () => {
      const res = await putUser(co2.admin.id, { roleIds: [co2.roles.sales] });
      expect(res.status).toBe(400);
      expect(await isActiveAdmin(co2.admin.id)).toBe(true);
    });

    it('with a second Admin, one may go; the last one may not', async () => {
      const second = await makeUser(t.prisma, co2.id, [co2.roles.admin], 'admin2');
      expect((await putUser(co2.admin.id, { isActive: false })).status).toBe(200);
      expect(await isActiveAdmin(co2.admin.id)).toBe(false);
      expect((await putUser(second.id, { isActive: false })).status).toBe(400);
      expect(await isActiveAdmin(second.id)).toBe(true);
    });
  });
});
