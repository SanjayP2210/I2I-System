import { ForbiddenException } from '@nestjs/common';
import { AuthUser, loadAuthUser } from '../src/common/auth';
import { ApprovalService } from '../src/workflow/approval.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Approvals are decided by ApprovalService from the limits set in Role Master (no amounts in code).
 * No document has an approve endpoint before Phase 2, so the service is exercised here against the real database;
 * Phase 2 documents must call it, and their e2e tests will repeat these cases over HTTP.
 */
describe('Approval limits and maker-checker (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let approvals: ApprovalService;
  const P = 'ord.order.approve';

  const asUser = async (roleIds: string[]): Promise<AuthUser> => {
    const u = await makeUser(t.prisma, co.id, roleIds, 'approver');
    return (await loadAuthUser(t.prisma, u.id, co.id))!;
  };
  const refused = (p: Promise<void>) => expect(p).rejects.toBeInstanceOf(ForbiddenException);
  const allowed = (p: Promise<void>) => expect(p).resolves.toBeUndefined();

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Approvals Co');
    approvals = t.app.get(ApprovalService);
  });
  afterAll(() => t.close());

  it('allows up to the role limit and refuses one paisa above it', async () => {
    const u = await asUser([await makeRole(t.prisma, co.id, [P], { limits: { [P]: 50000 } })]);
    await allowed(approvals.assertCanApprove(u, P, 50000));
    await allowed(approvals.assertCanApprove(u, P, '49999.99'));
    await refused(approvals.assertCanApprove(u, P, 50000.01));
  });

  it('uses the highest limit among the user\'s roles', async () => {
    const low = await makeRole(t.prisma, co.id, [P], { limits: { [P]: 50000 } });
    const high = await makeRole(t.prisma, co.id, [P], { limits: { [P]: 100000 } });
    const u = await asUser([low, high]);
    await allowed(approvals.assertCanApprove(u, P, 75000));
    await refused(approvals.assertCanApprove(u, P, 100000.01));
  });

  it('a role with the permission and no limit allows any amount', async () => {
    const u = await asUser([await makeRole(t.prisma, co.id, [P], { limits: { [P]: null } })]);
    await allowed(approvals.assertCanApprove(u, P, 100000000));
  });

  it('a user without the approve permission is refused', async () => {
    const u = await asUser([await makeRole(t.prisma, co.id, ['ord.order.view', 'ord.order.edit'])]);
    await refused(approvals.assertCanApprove(u, P, 1));
  });

  it('an inactive role\'s limit does not count', async () => {
    const limited = await makeRole(t.prisma, co.id, [P], { limits: { [P]: 1000 } });
    const unlimited = await makeRole(t.prisma, co.id, [P], { limits: { [P]: null } });
    const u = await asUser([limited, unlimited]);
    await allowed(approvals.assertCanApprove(u, P, 5000));
    await t.prisma.role.update({ where: { id: unlimited }, data: { isActive: false } });
    await refused(approvals.assertCanApprove(u, P, 5000));
    await allowed(approvals.assertCanApprove(u, P, 1000));
  });

  it('a limit on a different approve permission does not apply', async () => {
    const u = await asUser([await makeRole(t.prisma, co.id, ['dis.invoice.approve'], { limits: { 'dis.invoice.approve': null } })]);
    await refused(approvals.assertCanApprove(u, P, 1));
  });

  it('maker-checker: nobody approves a document they entered, not even Admin', async () => {
    const u = await asUser([await makeRole(t.prisma, co.id, [P], { limits: { [P]: null } })]);
    await refused(approvals.assertCanApprove(u, P, 1, u.userId));
    const admin = (await loadAuthUser(t.prisma, co.admin.id, co.id))!;
    await refused(approvals.assertCanApprove(admin, P, 1, admin.userId));
    await allowed(approvals.assertCanApprove(admin, P, 999999999, u.userId));
  });

  it('a limit changed in Role Master applies to the next approval', async () => {
    const admin = (await signIn(t, co.code, co.admin)).accessToken;
    const created = await t.http().post('/api/v1/roles').set(bearer(admin)).send({ name: 'Order approver', permissions: [P], approvalLimits: { [P]: 20000 } });
    expect(created.status).toBe(201);
    const u = await asUser([created.body.id]);
    await refused(approvals.assertCanApprove(u, P, 30000));
    const upd = await t.http().put(`/api/v1/roles/${created.body.id}`).set(bearer(admin))
      .send({ rowVersion: created.body.rowVersion, name: 'Order approver', permissions: [P], approvalLimits: { [P]: 40000 } });
    expect(upd.status).toBe(200);
    await allowed(approvals.assertCanApprove(u, P, 30000));
  });

  it('Role Master refuses negative, fractional-paise and non-Approve limits', async () => {
    const admin = (await signIn(t, co.code, co.admin)).accessToken;
    for (const approvalLimits of [{ [P]: -1 }, { [P]: 10.001 }, { 'ord.order.edit': 100 }]) {
      const res = await t.http().post('/api/v1/roles').set(bearer(admin)).send({ name: `Bad ${Math.random()}`, permissions: [P], approvalLimits });
      expect(res.status).toBe(400);
    }
  });
});
