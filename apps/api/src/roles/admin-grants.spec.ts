import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { ALL_PERMISSIONS, defaultRolePermissions } from '@erp/shared';

/**
 * The Admin role must hold every permission in the catalog (05_ROLES_PERMISSIONS):
 * - new companies get it from provisionTenantRoles (defaultRolePermissions('admin'));
 * - existing companies get each new key from the migration that adds it to the catalog.
 * A key added to the catalog without such a migration fails here.
 */
describe('Admin role holds every permission', () => {
  const dir = join(__dirname, '..', '..', 'prisma', 'migrations');
  const sql = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => readFileSync(join(dir, d.name, 'migration.sql'), 'utf8'))
    .join('\n');

  it('a new company\'s Admin role starts with every key', () => {
    expect([...defaultRolePermissions('admin')].sort()).toEqual([...ALL_PERMISSIONS].sort());
  });

  it('every key in the catalog is granted to existing Admin roles by a migration', () => {
    const missing = ALL_PERMISSIONS.filter((k) => !sql.includes(`'${k}'`));
    expect(missing).toEqual([]);
  });
});
