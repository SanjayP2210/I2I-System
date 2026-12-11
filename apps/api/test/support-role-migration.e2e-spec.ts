import { readFileSync } from 'fs';
import { join } from 'path';
import { createTestApp, makeTenant, TestApp } from './helpers';

/**
 * Migration phase2d1_addendum (01_DECISIONS #38): Support (order_control) books and edits orders, Sales views them.
 * Its role-update block runs here against companies seeded before the change: a seeded role never saved in Role
 * Master is updated; a role the company has customised (row_version above 1) keeps its own rights.
 */
describe('Support role order rights migration (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(() => t.close());

  const statements = () => {
    const sql = readFileSync(join(__dirname, '..', 'prisma', 'migrations', '20261215090000_phase2d1_addendum', 'migration.sql'), 'utf8');
    const m = /-- role-update:begin([\s\S]*?)-- role-update:end/.exec(sql);
    if (!m) throw new Error('role-update block not found');
    return m[1].split(/;\s*\n/).map((x) => x.replace(/^--.*$/gm, '').trim()).filter(Boolean);
  };
  const run = async () => { for (const s of statements()) await t.prisma.$executeRawUnsafe(s); };
  const OLD_SALES = ['ord.order.create', 'ord.order.edit', 'ord.order.export', 'ord.order.print'];
  const orderKeys = async (roleId: string) => (await t.prisma.rolePermission.findMany({ where: { roleId, permission: { startsWith: 'ord.order.' } } })).map((p) => p.permission).sort();

  it('moves order booking from Sales to Support in seeded roles only, and is safe to run twice', async () => {
    const seeded = await makeTenant(t.prisma, 'Seeded Co');
    const custom = await makeTenant(t.prisma, 'Custom Co');
    // Both start as companies seeded before 01 #38: Sales could book orders, Support had lost its booking rights.
    for (const co of [seeded, custom]) {
      await t.prisma.rolePermission.createMany({ data: OLD_SALES.map((permission) => ({ tenantId: co.id, roleId: co.roles.sales, permission })), skipDuplicates: true });
      await t.prisma.rolePermission.deleteMany({ where: { roleId: co.roles.order_control, permission: { in: ['ord.order.create', 'ord.order.edit'] } } });
    }
    // One company has saved both roles in Role Master.
    await t.prisma.role.updateMany({ where: { id: { in: [custom.roles.sales, custom.roles.order_control] } }, data: { rowVersion: 2 } });

    await run();
    await run();

    expect(await orderKeys(seeded.roles.sales)).toEqual(['ord.order.view']);
    expect(await orderKeys(seeded.roles.order_control)).toEqual(expect.arrayContaining(['ord.order.create', 'ord.order.edit', 'ord.order.view']));
    expect(await orderKeys(seeded.roles.order_control)).not.toContain('ord.order.approve');
    expect(await orderKeys(custom.roles.sales)).toEqual(expect.arrayContaining(OLD_SALES));
    expect(await orderKeys(custom.roles.order_control)).not.toContain('ord.order.create');
  });
});
