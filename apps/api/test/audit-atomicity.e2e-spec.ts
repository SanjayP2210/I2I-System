import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditEntry, AuditService } from '../src/common/audit.service';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

const MARK = 'AUDIT-FAIL';

/** Writes audit rows like the real service, but fails (after writing) when the change carries MARK. */
@Injectable()
class FailingAudit extends AuditService {
  async log(p: AuditEntry, db?: Prisma.TransactionClient): Promise<{ id: string }> {
    const row = await super.log(p, db);
    if (JSON.stringify(p.after ?? null).includes(MARK)) throw new Error('audit write failed (test)');
    return row;
  }
}

/**
 * Every change and its audit row are saved together or not at all (01_DECISIONS #32): when the audit write fails,
 * the change itself is rolled back, so the database never holds an unaudited change.
 */
describe('Audit in the same transaction (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp({ override: { provide: AuditService, useClass: FailingAudit } });
    co = await makeTenant(t.prisma, 'Atomic Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  const send = (method: 'post' | 'put', path: string, body: object) => t.http()[method](`/api/v1${path}`).set(bearer(admin)).send(body);
  const audits = () => t.prisma.auditLog.count({ where: { tenantId: co.id } });

  it('a new party, item, ledger, role or user is not saved when its audit row fails', async () => {
    const before = await audits();
    for (const [path, body, count] of [
      ['/masters/parties', { code: 'AF-P', name: MARK, type: 'CUSTOMER' }, () => t.prisma.party.count({ where: { tenantId: co.id, code: 'AF-P' } })],
      ['/masters/items', { code: 'AF-I', name: MARK, uomId: co.uomId }, () => t.prisma.item.count({ where: { tenantId: co.id, code: 'AF-I' } })],
      ['/masters/ledgers', { code: 'AF-L', name: MARK, group: 'ASSET' }, () => t.prisma.ledger.count({ where: { tenantId: co.id, code: 'AF-L' } })],
      ['/roles', { name: MARK, permissions: ['mst.item.view'] }, () => t.prisma.role.count({ where: { tenantId: co.id, name: MARK } })],
      ['/users', { username: 'auditfail', fullName: MARK, password: 'long-enough-1', roleIds: [co.roles.sales], branchIds: [co.branchId] }, () => t.prisma.user.count({ where: { tenantId: co.id, username: 'auditfail' } })],
    ] as const) {
      const res = await send('post', path, body);
      expect(res.status).toBe(500);
      expect(res.body.code).toBe('INTERNAL_ERROR');
      expect(await count()).toBe(0);
    }
    expect(await audits()).toBe(before);
  });

  it('an update is rolled back when its audit row fails, and the row keeps its version', async () => {
    const ok = await send('post', '/masters/items', { code: 'AF-U', name: 'Sample Pin', uomId: co.uomId });
    expect(ok.status).toBe(201);
    const res = await send('put', `/masters/items/${ok.body.id}`, { code: 'AF-U', name: MARK, uomId: co.uomId, rowVersion: ok.body.rowVersion });
    expect(res.status).toBe(500);
    const row = await t.prisma.item.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(row.name).toBe('Sample Pin');
    expect(row.rowVersion).toBe(ok.body.rowVersion);
  });

  it('a settings change is rolled back when its audit row fails', async () => {
    const before = (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
    const res = await send('put', '/settings', { rowVersion: before.rowVersion, gsp: { provider: MARK, username: '', enabled: false } });
    expect(res.status).toBe(500);
    expect((await t.http().get('/api/v1/settings').set(bearer(admin))).body).toEqual(before);
  });

  it('a role change and a user change are rolled back with their audit row', async () => {
    const role = await t.prisma.role.findUniqueOrThrow({ where: { id: co.roles.quality }, include: { permissions: true } });
    expect((await send('put', `/roles/${role.id}`, { rowVersion: role.rowVersion, name: MARK, permissions: [] })).status).toBe(500);
    const after = await t.prisma.role.findUniqueOrThrow({ where: { id: role.id }, include: { permissions: true } });
    expect(after.name).toBe(role.name);
    expect(after.permissions.length).toBe(role.permissions.length);

    const user = await t.prisma.user.findUniqueOrThrow({ where: { id: co.admin.id } });
    expect((await send('put', `/users/${user.id}`, { rowVersion: user.rowVersion, fullName: MARK })).status).toBe(500);
    expect((await t.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).fullName).toBe(user.fullName);
  });
});
