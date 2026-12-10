import { MasterApprovalService } from '../src/masters/master-approval';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Master approval (05_ROLES_PERMISSIONS): a company setting, off by default. When on, a new or changed party, item or
 * ledger is submitted; another user approves it through ApprovalService (maker-checker, Approval Rules) or rejects it
 * with a reason; only approved masters can be used on documents. Tenant isolation and stale saves.
 */
describe('Master approval (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let maker: string;
  let masters: MasterApprovalService;

  const http = (token: string) => ({
    get: (p: string) => t.http().get(`/api/v1/masters${p}`).set(bearer(token)),
    post: (p: string, b: object) => t.http().post(`/api/v1/masters${p}`).set(bearer(token)).send(b),
    put: (p: string, b: object) => t.http().put(`/api/v1/masters${p}`).set(bearer(token)).send(b),
  });
  const setApproval = async (token: string, on: boolean) => {
    const { rowVersion } = (await t.http().get('/api/v1/settings').set(bearer(token))).body;
    const res = await t.http().put('/api/v1/settings').set(bearer(token)).send({ rowVersion, masterApprovalRequired: on });
    expect(res.status).toBe(200);
    expect(res.body.masterApprovalRequired).toBe(on);
  };

  beforeAll(async () => {
    t = await createTestApp();
    masters = t.app.get(MasterApprovalService);
    co = await makeTenant(t.prisma, 'Master Approval Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    // The maker may create, edit and also approve masters: maker-checker must still stop them approving their own.
    const role = await makeRole(t.prisma, co.id, ['mst.party.view', 'mst.party.create', 'mst.party.edit', 'mst.party.approve', 'mst.ledger.view', 'mst.ledger.create', 'mst.item.view', 'mst.item.create']);
    maker = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'maker'))).accessToken;
  });
  afterAll(() => t.close());

  it('is off by default: a new master is approved at once and usable', async () => {
    const res = await http(maker).post('/parties', { code: 'MA-OFF', name: 'Off Party', type: 'CUSTOMER' });
    expect(res.status).toBe(201);
    expect(res.body.approvalStatus).toBe('APPROVED');
    expect((await http(maker).get('/parties?usable=true&q=MA-OFF')).body.total).toBe(1);
  });

  it('when on, a new master is submitted, is not usable, and its maker cannot approve it', async () => {
    await setApproval(admin, true);
    const p = (await http(maker).post('/parties', { code: 'MA-1', name: 'New Party', type: 'VENDOR' })).body;
    expect(p).toMatchObject({ approvalStatus: 'SUBMITTED', enteredByName: 'Sample maker' });
    expect((await http(maker).get('/parties?usable=true&q=MA-1')).body.total).toBe(0);
    await expect(t.prisma.$transaction((tx) => masters.assertUsable(tx, 'party', co.id, p.id))).rejects.toThrow(/not approved yet/);

    const own = await http(maker).post(`/parties/${p.id}/approve`, { rowVersion: p.rowVersion });
    expect(own.status).toBe(403);
    expect(own.body.message).toMatch(/another user must approve/);
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: p.id, action: 'APPROVE_REFUSED' } })).toBe(1);

    const pending = await http(admin).get('/parties?approvalStatus=SUBMITTED');
    expect(pending.body.items.map((x: { code: string }) => x.code)).toEqual(['MA-1']);
    const ok = await http(admin).post(`/parties/${p.id}/approve`, { rowVersion: p.rowVersion });
    expect(ok.status).toBe(200);
    const after = (await http(admin).get(`/parties/${p.id}`)).body;
    expect(after).toMatchObject({ approvalStatus: 'APPROVED', approvedByName: 'Sample admin' });
    await t.prisma.$transaction((tx) => masters.assertUsable(tx, 'party', co.id, p.id));
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entity: 'mst.party', entityId: p.id, action: 'APPROVE' } })).toBe(1);

    expect((await http(admin).post(`/parties/${p.id}/approve`, { rowVersion: after.rowVersion })).body.code).toBe('NOT_SUBMITTED');
  });

  it('a change to an approved master is submitted again', async () => {
    const p = (await http(admin).get('/parties?q=MA-1')).body.items[0];
    const res = await http(maker).put(`/parties/${p.id}`, { code: 'MA-1', name: 'New Party Pvt', type: 'VENDOR', rowVersion: p.rowVersion });
    expect(res.body).toMatchObject({ approvalStatus: 'SUBMITTED', approvedBy: null });
  });

  it('a reject needs a reason and is audited with it', async () => {
    const p = (await http(admin).get('/parties?q=MA-1')).body.items[0];
    const noReason = await http(admin).post(`/parties/${p.id}/reject`, { rowVersion: p.rowVersion, reason: '  ' });
    expect(noReason.status).toBe(400);
    expect(noReason.body.code).toBe('REASON_REQUIRED');
    expect((await http(admin).post(`/parties/${p.id}/reject`, { rowVersion: p.rowVersion })).body.code).toBe('VALIDATION_FAILED');
    const ok = await http(admin).post(`/parties/${p.id}/reject`, { rowVersion: p.rowVersion, reason: 'Wrong vendor name' });
    expect(ok.status).toBe(200);
    expect((await http(admin).get(`/parties/${p.id}`)).body).toMatchObject({ approvalStatus: 'REJECTED', rejectReason: 'Wrong vendor name' });
    const audit = await t.prisma.auditLog.findFirst({ where: { tenantId: co.id, entityId: p.id, action: 'REJECT' } });
    expect(audit?.reason).toBe('Wrong vendor name');
  });

  it('items and ledgers follow the same rule; a draft waits until it is submitted', async () => {
    const draft = (await http(maker).post('/items', { code: 'MA-I', name: 'Draft Item', uomId: co.uomId, draft: true })).body;
    expect(draft.approvalStatus).toBe('DRAFT');
    expect((await http(admin).post(`/items/${draft.id}/approve`, { rowVersion: draft.rowVersion })).body.code).toBe('NOT_SUBMITTED');
    const l = (await http(maker).post('/ledgers', { code: 'MA-L', name: 'Sample Ledger', group: 'ASSET' })).body;
    expect(l.approvalStatus).toBe('SUBMITTED');
    expect((await http(admin).post(`/ledgers/${l.id}/approve`, { rowVersion: l.rowVersion })).status).toBe(200);
  });

  it('the Approval Rules of gap 3 decide who approves a master', async () => {
    const checker = await makeRole(t.prisma, co.id, ['mst.ledger.view', 'mst.ledger.approve'], { name: 'Ledger Checker' });
    expect((await t.http().post('/api/v1/workflow/approval-rules').set(bearer(admin)).send({ docType: 'mst.ledger', step: 1, minAmount: 0, roleId: checker })).status).toBe(201);
    const l = (await http(maker).post('/ledgers', { code: 'MA-L2', name: 'Ruled Ledger', group: 'INCOME' })).body;
    const byAdmin = await http(admin).post(`/ledgers/${l.id}/approve`, { rowVersion: l.rowVersion });
    expect(byAdmin.status).toBe(403);
    expect(byAdmin.body.message).toMatch(/approved by the Ledger Checker role/);
    const checkerToken = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [checker], 'checker'))).accessToken;
    expect((await http(checkerToken).post(`/ledgers/${l.id}/approve`, { rowVersion: l.rowVersion })).status).toBe(200);
  });

  it('a stale approve gets 409 and changes nothing', async () => {
    const p = (await http(maker).post('/parties', { code: 'MA-2', name: 'Stale Party', type: 'CUSTOMER' })).body;
    expect((await http(maker).put(`/parties/${p.id}`, { code: 'MA-2', name: 'Stale Party 2', type: 'CUSTOMER', rowVersion: p.rowVersion })).status).toBe(200);
    const stale = await http(admin).post(`/parties/${p.id}/approve`, { rowVersion: p.rowVersion });
    expect(stale.status).toBe(409);
    expect((await http(admin).get(`/parties/${p.id}`)).body.approvalStatus).toBe('SUBMITTED');
  });

  it('keeps each company\'s masters and approvals to itself', async () => {
    const other = await makeTenant(t.prisma, 'Other Approval Co');
    const otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
    const p = (await http(admin).get('/parties?q=MA-2')).body.items[0];
    expect((await http(otherAdmin).post(`/parties/${p.id}/approve`, { rowVersion: p.rowVersion })).status).toBe(404);
    expect((await http(otherAdmin).post(`/parties/${p.id}/reject`, { rowVersion: p.rowVersion, reason: 'x' })).status).toBe(404);
    expect((await http(otherAdmin).get('/parties?approvalStatus=SUBMITTED')).body.total).toBe(0);
    await expect(t.prisma.$transaction((tx) => masters.assertUsable(tx, 'party', other.id, p.id))).rejects.toThrow(/not found/);
    expect((await http(admin).get(`/parties/${p.id}`)).body.approvalStatus).toBe('SUBMITTED');
  });
});
