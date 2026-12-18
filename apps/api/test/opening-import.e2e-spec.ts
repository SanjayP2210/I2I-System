import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/**
 * Pre-go-live: the opening balances import page's endpoints. Template with the company's codes (same key as the
 * import), dry run with row errors, all or nothing (refusal audited outside the transaction), a clean import saved as
 * one draft of the chosen branch and year (IMPORT audited in the same transaction as the entry), one live entry per
 * branch and year, maker-checker on the imported draft, hidden opening balances, tenant isolation. Sample data only.
 */
describe('Opening balances import (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let accounts: string;
  let hidden: string;
  let viewer: string;

  const H = (token: string, branch = 'HO') => ({ ...bearer(token), 'X-Branch': branch, 'X-FY': '2627' });
  const csv = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(',')).join('\r\n') + '\r\n');
  const HEAD = ['ledger', 'party', 'refno', 'refdate', 'duedate', 'debit', 'credit', 'remarks'];
  const upload = (token: string, file: Buffer, dryRun: boolean, branch = 'HO') =>
    t.http().post(`/api/v1/accounts/opening-balances/import?dryRun=${dryRun}`).set(H(token, branch)).attach('file', file, 'opening.csv');
  const clean = csv([
    HEAD,
    ['CASH', '', '', '', '', '5000', '0', 'Sample cash'],
    ['C-OBI', 'C-OBI', 'OLD-INV-9', '2026-02-01', '2026-03-01', '1200', '0', ''],
    ['V-OBI', 'V-OBI', 'OLD-BILL-9', '2026-02-10', '2026-03-10', '0', '700', ''],
  ]);

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Opening Import Co');
    await t.prisma.branch.create({ data: { tenantId: co.id, code: 'B2', name: 'Second Branch' } });
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    accounts = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.roles.accounts], 'accounts'))).accessToken;
    const keys = ['acc.opening_balance.view', 'acc.opening_balance.create', 'acc.opening_balance.edit'];
    hidden = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, keys, { hidden: ['opening_balance'] })], 'hidden'))).accessToken;
    viewer = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, ['acc.opening_balance.view'])], 'viewer'))).accessToken;
    for (const [code, type] of [['C-OBI', 'CUSTOMER'], ['V-OBI', 'VENDOR']]) {
      const p = await t.http().post('/api/v1/masters/parties').set(H(admin)).send({ code, name: `Sample ${type.toLowerCase()} ${code}`, type });
      expect(p.status).toBe(201);
    }
    // Another company's ledger code: never found from this company.
    const other = await makeTenant(t.prisma, 'Other Co');
    await t.prisma.ledger.create({ data: { tenantId: other.id, code: 'OTHER-ONLY', name: 'Sample other ledger', group: 'ASSET' } });
  });
  afterAll(() => t.close());

  it('gives the template with the company\'s codes to a role with the create key, and to no other', async () => {
    const x = await t.http().get('/api/v1/accounts/opening-balances/template').set(H(accounts));
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const c = await t.http().get('/api/v1/accounts/opening-balances/template?format=csv').set(H(accounts));
    expect(c.text).toContain(HEAD.join(','));
    const v = await t.http().get('/api/v1/accounts/opening-balances/template?format=values').set(H(accounts));
    expect(v.text).toContain('C-OBI');
    expect(v.text).not.toContain('OTHER-ONLY');
    expect((await t.http().get('/api/v1/accounts/opening-balances/template?format=pdf').set(H(accounts))).body.code).toBe('BAD_FORMAT');
    expect((await t.http().get('/api/v1/accounts/opening-balances/template').set(H(viewer))).status).toBe(403);
    expect((await upload(viewer, clean, true)).status).toBe(403);
  });

  it('a dry run lists every row with a problem and saves nothing; a confirm of that file is refused and audited', async () => {
    const bad = csv([
      HEAD,
      ['OTHER-ONLY', '', '', '', '', '10', '0', ''],
      ['CASH', '', '', '', '', '10', '10', ''],
      ['C-OBI', 'C-OBI', 'X1', '01-02-2026', '', '10', '0', ''],
      ['CASH', '', '', '', '', '20', '0', ''],
    ]);
    const d = await upload(accounts, bad, true);
    expect(d.status).toBe(200);
    expect(d.body.errors.map((e: { row: number }) => e.row)).toEqual([2, 3, 4]);
    expect(d.body.errors[0].message).toMatch(/OTHER-ONLY.*not found/);
    const refused = await upload(accounts, bad, false);
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('IMPORT_HAS_ERRORS');
    expect(await t.prisma.openingBalance.count({ where: { tenantId: co.id } })).toBe(0);
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'IMPORT_REFUSED', entity: 'acc.opening_balance' } })).toBe(1);
  });

  it('a clean dry run counts ledger lines, customer and vendor bills and the suspense, and saves nothing', async () => {
    const d = await upload(accounts, clean, true);
    expect(d.body).toMatchObject({ dryRun: true, total: 3, valid: 3, errors: [], created: 0, docId: null, fyCode: '2627', branchId: co.branchId });
    expect(d.body.breakdown).toEqual({ ledgerLines: 1, customerLines: 1, vendorLines: 1, totalDebit: 6200, totalCredit: 700, suspense: 5500 });
    expect(await t.prisma.openingBalance.count({ where: { tenantId: co.id } })).toBe(0);
  });

  it('a confirm saves one draft of the branch and year, audited with the entry; a second file is refused for that branch', async () => {
    const r = await upload(accounts, clean, false);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ dryRun: false, created: 3 });
    const ob = await t.prisma.openingBalance.findFirstOrThrow({ where: { id: r.body.docId, tenantId: co.id }, include: { lines: true } });
    expect(ob).toMatchObject({ branchId: co.branchId, fyCode: '2627', status: 'DR' });
    expect(ob.lines).toHaveLength(3);
    for (const action of ['IMPORT', 'CREATE']) expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action, entity: 'acc.opening_balance', entityId: ob.id } })).toBe(1);
    const again = await upload(accounts, clean, true);
    expect(again.body.errors).toEqual([{ row: 0, message: expect.stringMatching(/already has an opening balance entry/) }]);
    // Branch scope: the same file goes into the second branch as its own entry.
    const b2 = await upload(accounts, clean, false, 'B2');
    expect(b2.status).toBe(200);
    expect((await t.prisma.openingBalance.findFirstOrThrow({ where: { id: b2.body.docId } })).branchId).not.toBe(co.branchId);
    expect((await t.http().get(`/api/v1/accounts/opening-balances/${b2.body.docId}`).set(H(accounts))).status).toBe(404);
  });

  it('the importer cannot approve the imported draft (maker-checker)', async () => {
    await t.prisma.branch.create({ data: { tenantId: co.id, code: 'B3', name: 'Third Branch' } });
    const both = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [co.adminRoleId], 'admintwo'))).accessToken;
    const imp = await upload(both, csv([HEAD, ['CASH', '', '', '', '', '1', '0', '']]), false, 'B3');
    expect(imp.status).toBe(200);
    const ob = await t.prisma.openingBalance.findFirstOrThrow({ where: { id: imp.body.docId } });
    const s = await t.http().post(`/api/v1/accounts/opening-balances/${ob.id}/submit`).set(H(both, 'B3')).send({ rowVersion: ob.rowVersion });
    expect(s.status).toBe(200);
    const self = await t.http().post(`/api/v1/accounts/opening-balances/${ob.id}/approve`).set(H(both, 'B3')).send({ rowVersion: s.body.rowVersion });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe('MAKER_CHECKER');
  });

  it('a role that hides opening balances cannot import them; the refusal is audited', async () => {
    const before = await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'IMPORT_REFUSED' } });
    const r = await upload(hidden, clean, true);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('FIELD_HIDDEN');
    expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'IMPORT_REFUSED' } })).toBe(before + 1);
  });
});
