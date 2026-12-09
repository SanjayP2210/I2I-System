import { readFileSync } from 'fs';
import { join } from 'path';
import { createTestApp, makeTenant, TestApp } from './helpers';

/**
 * Migration branch_and_fy grants the new Branches and Financial Years keys to every company's Admin role. This runs
 * its admin-grant block against a company whose Admin role lacks them (as an existing company did), twice, to show
 * the grant works and is safe to repeat, and that it touches only Admin roles.
 */
describe('Admin grant for new permissions (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(() => t.close());

  const block = () => {
    const sql = readFileSync(join(__dirname, '..', 'prisma', 'migrations', '20261209120000_branch_and_fy', 'migration.sql'), 'utf8');
    const m = /-- admin-grant:begin([\s\S]*?)-- admin-grant:end/.exec(sql);
    if (!m) throw new Error('admin-grant block not found');
    return m[1];
  };

  it('gives an existing company\'s Admin role the new keys, and only Admin', async () => {
    const co = await makeTenant(t.prisma, 'Old Co');
    await t.prisma.rolePermission.deleteMany({ where: { roleId: co.roles.admin, OR: [{ permission: { startsWith: 'sys.branch.' } }, { permission: { startsWith: 'sys.fy.' } }] } });
    const count = (roleId: string) => t.prisma.rolePermission.count({ where: { roleId, OR: [{ permission: { startsWith: 'sys.branch.' } }, { permission: { startsWith: 'sys.fy.' } }] } });
    expect(await count(co.roles.admin)).toBe(0);

    await t.prisma.$executeRawUnsafe(block());
    await t.prisma.$executeRawUnsafe(block()); // safe to run twice
    expect(await count(co.roles.admin)).toBe(10);
    expect(await count(co.roles.sales)).toBe(0);
  });
});
