import { bearer, createTestApp, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Optimistic locking (02 rule 3, 01_DECISIONS #30): every edit sends the rowVersion it loaded. When someone else saved
 * first, the stale save gets 409 and changes nothing, so the first person's change is never silently lost.
 */
describe('Optimistic locking (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Locking Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  const put = (path: string, body: object) => t.http().put(`/api/v1${path}`).set(bearer(admin)).send(body);

  /** Two people load the same version; the first saves, the second's save must be refused and leave the first's change. */
  async function expectStaleSaveRefused(path: string, version: () => Promise<number>, first: object, second: object, read: () => Promise<unknown>, firstValue: unknown) {
    const loaded = await version();
    const ok = await put(path, { ...first, rowVersion: loaded });
    expect(ok.status).toBe(200);
    expect(await version()).toBe(loaded + 1);
    const stale = await put(path, { ...second, rowVersion: loaded });
    expect(stale.status).toBe(409);
    expect(stale.body.message).toMatch(/changed by someone else/);
    expect(await read()).toEqual(firstValue);
    expect(await version()).toBe(loaded + 1);
  }

  it.each([
    ['parties', 'party', { code: 'OL-P', name: 'Lock Party', type: 'CUSTOMER' }],
    ['items', 'item', { code: 'OL-I', name: 'Lock Item' }],
    ['ledgers', 'ledger', { code: 'OL-L', name: 'Lock Ledger', group: 'ASSET' }],
  ] as const)('masters/%s: a stale save gets 409 and changes nothing', async (path, model, given) => {
    const body = path === 'items' ? { ...given, uomId: co.uomId } : given;
    const created = await t.http().post(`/api/v1/masters/${path}`).set(bearer(admin)).send(body);
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const row = () => (t.prisma[model] as unknown as { findUniqueOrThrow: (a: object) => Promise<{ name: string; rowVersion: number }> }).findUniqueOrThrow({ where: { id } });
    await expectStaleSaveRefused(`/masters/${path}/${id}`, async () => (await row()).rowVersion,
      { ...body, name: 'First save' }, { ...body, name: 'Second save' }, async () => (await row()).name, 'First save');
  });

  it('users: a stale save gets 409 and changes nothing', async () => {
    const u = await makeUser(t.prisma, co.id, [co.roles.sales], 'locked');
    const row = () => t.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    await expectStaleSaveRefused(`/users/${u.id}`, async () => (await row()).rowVersion,
      { fullName: 'First save' }, { fullName: 'Second save' }, async () => (await row()).fullName, 'First save');
  });

  it('roles: a stale save gets 409 and changes nothing (rights included)', async () => {
    const roleId = co.roles.stores;
    const row = () => t.prisma.role.findUniqueOrThrow({ where: { id: roleId }, include: { permissions: true } });
    await expectStaleSaveRefused(`/roles/${roleId}`, async () => (await row()).rowVersion,
      { name: 'Stores first', permissions: ['sto.grn.view'] }, { name: 'Stores second', permissions: ['sto.grn.create'] },
      async () => { const r = await row(); return [r.name, r.permissions.map((p) => p.permission).sort()]; },
      ['Stores first', ['sto.grn.view']]);
  });

  it('settings: a stale save gets 409 and changes nothing', async () => {
    const settings = async () => (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
    await expectStaleSaveRefused('/settings', async () => (await settings()).rowVersion,
      { stockValuation: 'FIFO' }, { stockValuation: 'WEIGHTED_AVG' }, async () => (await settings()).stockValuation, 'FIFO');
  });

  it('settings: a save without rowVersion is refused', async () => {
    expect((await put('/settings', { stockValuation: 'FIFO' })).status).toBe(400);
  });
});
