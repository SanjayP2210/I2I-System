import { ForbiddenException } from '@nestjs/common';
import { AuthUser, loadAuthUser } from '../src/common/auth';
import { ApprovalService } from '../src/workflow/approval.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Approval Rules page (/admin/approvals) and WorkflowModule: rules by document type, step and amount band; the
 * ApprovalService decides the next approver (maker-checker, limit, next step) and audits the result.
 * Invented sample amounts; limits come from Role Master, steps from the rules.
 */
describe('Approval rules (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let approvals: ApprovalService;
  let manager: string;
  let director: string;
  const DOC = 'sal.quotation';
  const P = `${DOC}.approve`;

  const api = (token = admin) => ({
    get: (path: string) => t.http().get(`/api/v1/workflow/approval-rules${path}`).set(bearer(token)),
    post: (body: object) => t.http().post('/api/v1/workflow/approval-rules').set(bearer(token)).send(body),
    put: (id: string, body: object) => t.http().put(`/api/v1/workflow/approval-rules/${id}`).set(bearer(token)).send(body),
  });
  const asUser = async (roleIds: string[]): Promise<AuthUser> => {
    const u = await makeUser(t.prisma, co.id, roleIds, 'approver');
    return (await loadAuthUser(t.prisma, u.id, co.id))!;
  };

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Rules Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    approvals = t.app.get(ApprovalService);
    manager = await makeRole(t.prisma, co.id, [P], { name: 'Sample Manager', limits: { [P]: 100000 } });
    director = await makeRole(t.prisma, co.id, [P], { name: 'Sample Director', limits: { [P]: null } });
  });
  afterAll(() => t.close());

  it('stores rules by document type, step and amount band, and shows the chain for an amount', async () => {
    const s1 = await api().post({ docType: DOC, step: 1, minAmount: 0, maxAmount: null, roleId: manager });
    expect(s1.status).toBe(201);
    expect(s1.body).toMatchObject({ docType: DOC, docTypeLabel: 'Quotation', step: 1, role: { name: 'Sample Manager' }, rowVersion: 1 });
    expect((await api().post({ docType: DOC, step: 2, minAmount: 100000.01, roleId: director })).status).toBe(201);

    const small = await api().get(`/chain?docType=${DOC}&amount=50000`);
    expect(small.body.steps.map((s: { roleName: string }) => s.roleName)).toEqual(['Sample Manager']);
    const big = await api().get(`/chain?docType=${DOC}&amount=250000`);
    expect(big.body.steps.map((s: { step: number; roleName: string }) => [s.step, s.roleName])).toEqual([[1, 'Sample Manager'], [2, 'Sample Director']]);

    const list = await api().get(`?docType=${DOC}`);
    expect(list.body).toMatchObject({ total: 2, page: 1 });
  });

  it('refuses overlapping bands in one step, a role that cannot approve, and an unknown document type', async () => {
    const overlap = await api().post({ docType: DOC, step: 2, minAmount: 500000, maxAmount: 900000, roleId: director });
    expect(overlap.status).toBe(400);
    expect(overlap.body.code).toBe('BAND_OVERLAP');
    const noRight = await api().post({ docType: DOC, step: 3, minAmount: 0, roleId: co.roles.stores });
    expect(noRight.status).toBe(400);
    expect(noRight.body).toMatchObject({ code: 'ROLE_CANNOT_APPROVE', fieldErrors: [{ field: 'roleId' }] });
    expect((await api().post({ docType: 'sys.user', step: 1, minAmount: 0, roleId: manager })).body.code).toBe('DOC_TYPE_UNKNOWN');
    const band = await api().post({ docType: DOC, step: 3, minAmount: 10, maxAmount: 5, roleId: director });
    expect(band.body.code).toBe('BAND_INVALID');
  });

  it('decides the next approver: maker-checker, within the limit approved, above it the next step; every result audited', async () => {
    const maker = await asUser([manager]);
    const mgr = await asUser([manager]);
    const dir = await asUser([director]);
    const doc = { docType: DOC, docId: '00000000-0000-4000-8000-000000000001', entryUserId: maker.userId };

    await expect(approvals.approve(maker, { ...doc, amount: 1000 })).rejects.toBeInstanceOf(ForbiddenException);
    expect(await approvals.approve(mgr, { ...doc, amount: 100000 })).toEqual({ outcome: 'APPROVED', step: 1 });
    const moved = await approvals.approve(mgr, { ...doc, amount: 250000 });
    expect(moved).toEqual({ outcome: 'NEXT_STEP', step: 1, nextStep: 2, nextRoleId: director, nextRoleName: 'Sample Director' });
    expect(await approvals.nextApprover(co.id, DOC, 250000, 1)).toMatchObject({ step: 2, roleId: director });
    await expect(approvals.approve(mgr, { ...doc, amount: 250000, atStep: 2 })).rejects.toThrow(/approved by the Sample Director role/);
    await expect(approvals.approve(dir, { ...doc, amount: 250000, atStep: 2, approvedBy: [dir.userId] })).rejects.toThrow(/earlier step/);
    expect(await approvals.approve(dir, { ...doc, amount: 250000, atStep: 2, approvedBy: [mgr.userId] })).toEqual({ outcome: 'APPROVED', step: 2 });

    const trail = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entity: DOC, entityId: doc.docId } });
    const of = (action: string, userId: string) => trail.filter((x) => x.action === action && x.userId === userId);
    expect(trail).toHaveLength(6);
    expect(of('APPROVE_REFUSED', maker.userId)[0].reason).toMatch(/another user must approve/);
    expect(of('APPROVE', mgr.userId)).toHaveLength(1);
    expect(of('APPROVE_STEP', mgr.userId)[0].after).toMatchObject({ amount: '250000.00', outcome: 'NEXT_STEP', nextStep: 2 });
    expect(of('APPROVE_REFUSED', mgr.userId)).toHaveLength(1);
    expect(of('APPROVE_REFUSED', dir.userId)[0].reason).toMatch(/earlier step/);
    expect(of('APPROVE', dir.userId)[0].after).toMatchObject({ outcome: 'APPROVED', step: 2 });
  });

  it('a stale save gets 409 and changes nothing', async () => {
    const r = (await api().post({ docType: 'ord.order', step: 1, minAmount: 0, roleId: co.roles.admin })).body;
    const body = { docType: 'ord.order', step: 1, roleId: co.roles.admin };
    const first = await api().put(r.id, { ...body, minAmount: 10, rowVersion: r.rowVersion });
    expect(first.status).toBe(200);
    const stale = await api().put(r.id, { ...body, minAmount: 20, rowVersion: r.rowVersion });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('VERSION_CONFLICT');
    expect((await t.prisma.approvalRule.findUniqueOrThrow({ where: { id: r.id } })).minAmount.toFixed(2)).toBe('10.00');
  });

  it('keeps each company\'s rules to itself, and never uses another company\'s role', async () => {
    const other = await makeTenant(t.prisma, 'Other Rules Co');
    const otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
    const mine = (await api().get(`?docType=${DOC}`)).body.items[0];
    expect((await api(otherAdmin).get(`/${mine.id}`)).status).toBe(404);
    expect((await api(otherAdmin).put(mine.id, { docType: DOC, step: 1, minAmount: 0, roleId: other.roles.admin, rowVersion: mine.rowVersion })).status).toBe(404);
    expect((await api(otherAdmin).get('')).body.total).toBe(0);
    expect((await api(otherAdmin).get(`/chain?docType=${DOC}&amount=250000`)).body.steps).toEqual([]);
    expect((await api(otherAdmin).post({ docType: DOC, step: 1, minAmount: 0, roleId: manager })).status).toBe(404);
    // A rule of one company never decides another company's approvals.
    const otherDir = (await loadAuthUser(t.prisma, (await makeUser(t.prisma, other.id, [other.roles.admin], 'x')).id, other.id))!;
    expect(await approvals.approve(otherDir, { docType: DOC, docId: '00000000-0000-4000-8000-000000000002', amount: 250000 })).toEqual({ outcome: 'APPROVED', step: null });
  });
});
