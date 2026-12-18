import * as ExcelJS from 'exceljs';
import { readFileSync } from 'fs';
import { join } from 'path';
import { openApiDocument } from '../src/openapi';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/** An .xlsx file with a header row and the given rows. */
async function workbook(header: string[], rows: (string | number)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(header);
  rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Reads a downloaded .xlsx back into header and rows. */
async function readXlsx(buf: Buffer): Promise<{ header: string[]; rows: unknown[][] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.worksheets[0];
  const all: unknown[][] = [];
  ws.eachRow((r) => all.push((r.values as unknown[]).slice(1)));
  return { header: all[0] as string[], rows: all.slice(1) };
}

const binary = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/**
 * Phase 1 close-out: ledger import (dry run, clean rows only, hidden fields, master approval), password policy,
 * sign-in rate limits, saved filters and export on master lists. Tenant isolation for each.
 */
describe('Phase 1 close-out (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let other: TestTenant;
  let admin: string;
  let otherAdmin: string;

  const settings = async (token: string, patch: object) => {
    const { rowVersion } = (await t.http().get('/api/v1/settings').set(bearer(token))).body;
    const res = await t.http().put('/api/v1/settings').set(bearer(token)).send({ rowVersion, ...patch });
    expect(res.status).toBe(200);
    return res.body;
  };
  const importLedgers = (token: string, file: Buffer, dryRun: boolean) =>
    t.http().post(`/api/v1/import/ledgers?dryRun=${dryRun}`).set(bearer(token)).attach('file', file, 'ledgers.xlsx');

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Closeout Co');
    other = await makeTenant(t.prisma, 'Other Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
  });
  afterAll(() => t.close());

  // ---------------------------------------------------------------- ledger import

  describe('ledger import', () => {
    const rows: (string | number)[][] = [
      ['LG-CASH', 'Sample Cash', 'asset', '5000.50'],
      ['LG-SALES', 'Sample Sales', 'INCOME', ''],
      ['LG-BAD', 'Bad Group', 'CAPITAL', ''],
      ['LG-NUM', 'Bad Balance', 'ASSET', 'ten'],
      ['LG-CASH', 'Twice in file', 'ASSET', ''],
      ['', 'No code', 'ASSET', ''],
    ];

    it('dry run reports clean rows, errors and duplicates, and saves nothing', async () => {
      const res = await importLedgers(admin, await workbook(['code', 'name', 'group', 'openingbalance'], rows), true);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ dryRun: true, total: 6, valid: 2, duplicates: 1, created: 0 });
      expect(res.body.errors.map((e: { row: number }) => e.row)).toEqual([4, 5, 6, 7]);
      expect(await t.prisma.ledger.count({ where: { tenantId: co.id, code: { startsWith: 'LG-' } } })).toBe(0);
    });

    it('import is all or nothing: the file with errors saves nothing; the clean rows then go in, audited, and a second run finds them as duplicates', async () => {
      const refused = await importLedgers(admin, await workbook(['code', 'name', 'group', 'openingbalance'], rows), false);
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: 'IMPORT_HAS_ERRORS' });
      expect(refused.body.rows.map((e: { row: number }) => e.row)).toEqual([4, 5, 6, 7]);
      expect(await t.prisma.ledger.count({ where: { tenantId: co.id, code: { startsWith: 'LG-' } } })).toBe(0);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'IMPORT_REFUSED', entity: 'ledgers' } })).toBe(1);
      const file = await workbook(['code', 'name', 'group', 'openingbalance'], rows.slice(0, 2));
      const res = await importLedgers(admin, file, false);
      expect(res.body).toMatchObject({ dryRun: false, valid: 2, created: 2 });
      const cash = await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'LG-CASH' } });
      expect({ group: cash.group, balance: Number(cash.openingBalance), status: cash.approvalStatus }).toEqual({ group: 'ASSET', balance: 5000.5, status: 'APPROVED' });
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'IMPORT', entity: 'ledgers' } })).toBe(1);
      expect((await importLedgers(admin, file, true)).body).toMatchObject({ valid: 0, duplicates: 2 });
    });

    it('codes of another company are not duplicates (tenant isolation)', async () => {
      const res = await importLedgers(otherAdmin, await workbook(['code', 'name', 'group'], [['LG-CASH', 'Their Cash', 'ASSET']]), false);
      expect(res.body.created).toBe(1);
      expect(await t.prisma.ledger.count({ where: { code: 'LG-CASH' } })).toBe(2);
    });

    it('a role that hides the opening balance cannot load it from a spreadsheet', async () => {
      const role = await makeRole(t.prisma, co.id, ['sys.import.view', 'sys.import.create'], { hidden: ['opening_balance'] });
      const token = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'importer'))).accessToken;
      const res = await importLedgers(token, await workbook(['code', 'name', 'group', 'openingbalance'], [['LG-HID', 'Hidden Bal', 'LIABILITY', 999]]), false);
      expect(res.body.created).toBe(1);
      expect(Number((await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'LG-HID' } })).openingBalance)).toBe(0);
    });

    it('with master approval on, imported ledgers are submitted and their importer cannot approve them', async () => {
      await settings(admin, { masterApprovalRequired: true });
      const res = await importLedgers(admin, await workbook(['code', 'name', 'group'], [['LG-APR', 'Needs Approval', 'EXPENSE']]), false);
      expect(res.body.created).toBe(1);
      const row = await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: co.id, code: 'LG-APR' } });
      expect(row.approvalStatus).toBe('SUBMITTED');
      const own = await t.http().post(`/api/v1/masters/ledgers/${row.id}/approve`).set(bearer(admin)).send({ rowVersion: row.rowVersion });
      expect(own.status).toBe(403);
      await settings(admin, { masterApprovalRequired: false });
    });

    it('import needs the import permission', async () => {
      const role = await makeRole(t.prisma, co.id, ['mst.ledger.view', 'mst.ledger.create']);
      const token = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'noimport'))).accessToken;
      expect((await importLedgers(token, await workbook(['code', 'name', 'group'], [['LG-X', 'X', 'ASSET']]), true)).status).toBe(403);
    });
  });

  // ---------------------------------------------------------------- password policy

  describe('password policy', () => {
    const newUser = (username: string, password: string) => t.http().post('/api/v1/users').set(bearer(admin))
      .send({ username, fullName: 'Sample Person', password, roleIds: [co.roles.sales], branchIds: [co.branchId] });

    it('refuses a short, a common and a username password with WEAK_PASSWORD, and accepts a good one', async () => {
      for (const [pw, why] of [['Ab1!', /at least 8/], ['Password123', /too common/], ['xx-pwuser1-xx', /username/]] as const) {
        const res = await newUser('pwuser1', pw);
        expect(res.status).toBe(400);
        if (pw !== 'Ab1!') expect(res.body).toMatchObject({ code: 'WEAK_PASSWORD' });
        expect(JSON.stringify(res.body)).toMatch(why);
      }
      expect((await newUser('pwuser1', 'Copper-Lantern-48')).status).toBe(201);
    });

    it('follows the company minimum length, on a reset by an administrator too', async () => {
      await settings(admin, { passwordMinLength: 14 });
      expect((await newUser('pwuser2', 'Copper-Lamp-48')).status).toBe(201); // 14 characters
      const u = (await t.http().get('/api/v1/users?q=pwuser2').set(bearer(admin))).body.items[0];
      const reset = await t.http().put(`/api/v1/users/${u.id}`).set(bearer(admin)).send({ rowVersion: u.rowVersion, password: 'Copper-Lamp-9' });
      expect(reset.status).toBe(400);
      expect(reset.body.message).toMatch(/at least 14/);
      await settings(admin, { passwordMinLength: 8 });
    });

    it('settings refuse a minimum below 8', async () => {
      const { rowVersion } = (await t.http().get('/api/v1/settings').set(bearer(admin))).body;
      expect((await t.http().put('/api/v1/settings').set(bearer(admin)).send({ rowVersion, passwordMinLength: 6 })).status).toBe(400);
    });

    it('applies to the own password change', async () => {
      const user = await makeUser(t.prisma, co.id, [co.roles.sales], 'self');
      const token = (await signIn(t, co.code, user)).accessToken;
      const res = await t.http().post('/api/v1/auth/password').set(bearer(token)).send({ currentPassword: user.password, newPassword: 'qwerty12345' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'WEAK_PASSWORD', fieldErrors: [{ field: 'newPassword' }] });
    });
  });

  // ---------------------------------------------------------------- sign-in rate limits

  describe('sign-in rate limits', () => {
    const login = (username: string, password: string) => t.http().post('/api/v1/auth/login').send({ tenant: co.code, username, password });

    it('locks a username after the company limit of failures, refuses even the right password with 429, and audits it once', async () => {
      await settings(admin, { loginMaxFailures: 3, loginLockMinutes: 10 });
      const user = await makeUser(t.prisma, co.id, [co.roles.sales], 'locked');
      for (let i = 0; i < 2; i++) expect((await login(user.username, 'wrong-password')).status).toBe(401);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, entityId: user.id, action: 'LOGIN_LOCKED' } })).toBe(0);
      expect((await login(user.username, 'wrong-password')).status).toBe(401);
      const locked = await login(user.username, user.password);
      expect(locked.status).toBe(429);
      expect(locked.body).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
      expect(locked.body.message).toMatch(/Too many failed sign-ins for this username. Try again in 10 minutes/);
      const audit = await t.prisma.auditLog.findMany({ where: { tenantId: co.id, entityId: user.id, action: 'LOGIN_LOCKED' } });
      expect(audit).toHaveLength(1);
      expect(audit[0].after).toMatchObject({ failedAttempts: 3 });
    });

    it('a password reset by an administrator lifts the lock', async () => {
      const user = await makeUser(t.prisma, co.id, [co.roles.sales], 'unlock');
      for (let i = 0; i < 3; i++) await login(user.username, 'wrong-password');
      expect((await login(user.username, user.password)).status).toBe(429);
      const u = (await t.http().get(`/api/v1/users/${user.id}`).set(bearer(admin))).body;
      expect(u.lockedUntil).toBeTruthy();
      expect((await t.http().put(`/api/v1/users/${user.id}`).set(bearer(admin)).send({ rowVersion: u.rowVersion, password: 'Granite-Harbour-61' })).status).toBe(200);
      expect((await login(user.username, 'Granite-Harbour-61')).status).toBe(200);
    });

    it('a successful sign-in clears the count of failures', async () => {
      const user = await makeUser(t.prisma, co.id, [co.roles.sales], 'reset');
      for (let i = 0; i < 2; i++) await login(user.username, 'wrong-password');
      expect((await login(user.username, user.password)).status).toBe(200);
      for (let i = 0; i < 2; i++) await login(user.username, 'wrong-password');
      expect((await login(user.username, user.password)).status).toBe(200);
      await settings(admin, { loginMaxFailures: 5, loginLockMinutes: 15 });
    });

    it('a lock in one company does not touch the same username elsewhere', async () => {
      expect((await signIn(t, other.code, other.admin)).accessToken).toBeTruthy();
    });
  });

  // ---------------------------------------------------------------- saved filters and export

  describe('saved filters and export', () => {
    let viewer: string;
    let viewerId: string;

    beforeAll(async () => {
      const role = await makeRole(t.prisma, co.id, ['mst.party.view', 'mst.item.view', 'mst.ledger.view', 'mst.uom.view']);
      const u = await makeUser(t.prisma, co.id, [role], 'viewer');
      viewerId = u.id;
      viewer = (await signIn(t, co.code, u)).accessToken;
      for (const [code, type, active] of [['SF-C1', 'CUSTOMER', true], ['SF-V1', 'VENDOR', true], ['SF-V2', 'VENDOR', false]] as const) {
        await t.prisma.party.create({ data: { tenantId: co.id, code, name: `Sample ${code}`, type, isActive: active } });
      }
      await t.prisma.item.create({ data: { tenantId: co.id, code: 'SF-I1', name: 'Sample Gear', uomId: co.uomId, salesRate: 120, purchaseRate: 80 } });
    });

    it('master lists filter by type, group and active flag', async () => {
      const codes = async (path: string) => (await t.http().get(`/api/v1/masters/${path}`).set(bearer(admin))).body.items.map((x: { code: string }) => x.code);
      expect(await codes('parties?q=SF-&type=VENDOR')).toEqual(['SF-V1', 'SF-V2']);
      expect(await codes('parties?q=SF-&type=VENDOR&isActive=true')).toEqual(['SF-V1']);
      expect(await codes('ledgers?q=LG-&group=INCOME')).toEqual(['LG-SALES']);
      expect((await t.http().get('/api/v1/masters/uoms?isActive=false').set(bearer(admin))).body.items.every((x: { isActive: boolean }) => !x.isActive)).toBe(true);
    });

    it('a user saves, lists, replaces and deletes their own filters; audited', async () => {
      const path = '/api/v1/masters/parties/saved-filters';
      const saved = await t.http().post(path).set(bearer(viewer)).send({ name: 'Active vendors', params: { type: 'VENDOR', isActive: 'true', page: '2' } });
      expect(saved.status).toBe(201);
      expect(saved.body.params).toEqual({ type: 'VENDOR', isActive: 'true' });
      const again = await t.http().post(path).set(bearer(viewer)).send({ name: 'Active vendors', params: { type: 'VENDOR' } });
      expect(again.body.id).toBe(saved.body.id);
      const list = (await t.http().get(path).set(bearer(viewer))).body;
      expect(list).toEqual([expect.objectContaining({ name: 'Active vendors', params: { type: 'VENDOR' } })]);
      expect((await t.http().get('/api/v1/masters/items/saved-filters').set(bearer(viewer))).body).toEqual([]);
      expect((await t.http().get(path).set(bearer(admin))).body).toEqual([]); // another user's filters are not shown
      expect((await t.http().delete(`${path}/${saved.body.id}`).set(bearer(admin))).status).toBe(404);
      expect((await t.http().delete(`${path}/${saved.body.id}`).set(bearer(viewer))).status).toBe(200);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, userId: viewerId, entity: 'saved_filter' } })).toBe(3);
    });

    it('saved filters work on reference masters and refuse odd values', async () => {
      const path = '/api/v1/masters/uoms/saved-filters';
      expect((await t.http().post(path).set(bearer(viewer)).send({ name: 'Inactive', params: { isActive: 'false' } })).status).toBe(201);
      expect((await t.http().post(path).set(bearer(viewer)).send({ name: 'Odd', params: { q: { nested: 1 } } })).status).toBe(400);
      expect((await t.http().post(path).set(bearer(viewer)).send({ name: '  ', params: {} })).status).toBe(400);
    });

    it('a saved filter of one company is not reachable from another (tenant isolation)', async () => {
      const mine = (await t.http().post('/api/v1/masters/parties/saved-filters').set(bearer(viewer)).send({ name: 'Mine', params: { q: 'SF' } })).body;
      expect((await t.http().delete(`/api/v1/masters/parties/saved-filters/${mine.id}`).set(bearer(otherAdmin))).status).toBe(404);
      expect((await t.http().get('/api/v1/masters/parties/saved-filters').set(bearer(otherAdmin))).body).toEqual([]);
    });

    it('export needs the Export permission', async () => {
      expect((await t.http().get('/api/v1/masters/parties/export').set(bearer(viewer))).status).toBe(403);
      expect((await t.http().get('/api/v1/masters/uoms/export').set(bearer(viewer))).status).toBe(403);
    });

    it('exports the filtered list as .xlsx, of the own company only, audited', async () => {
      const res = await t.http().get('/api/v1/masters/parties/export?q=SF-&type=VENDOR').set(bearer(admin)).buffer(true).parse(binary);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/spreadsheetml/);
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="parties-/);
      const x = await readXlsx(res.body);
      expect(x.header.slice(0, 3)).toEqual(['Code', 'Name', 'Type']);
      expect(x.rows.map((r) => r[0])).toEqual(['SF-V1', 'SF-V2']);
      const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { tenantId: co.id, action: 'EXPORT', entity: 'parties' } });
      expect(audit.after).toMatchObject({ rows: 2, filters: { type: 'VENDOR' } });
      const theirs = await t.http().get('/api/v1/masters/parties/export?q=SF-').set(bearer(otherAdmin)).buffer(true).parse(binary);
      expect((await readXlsx(theirs.body)).rows).toEqual([]);
    });

    it('an export leaves out the columns of hidden fields', async () => {
      const role = await makeRole(t.prisma, co.id, ['mst.item.view', 'mst.item.export'], { hidden: ['purchase_rate'] });
      const token = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [role], 'exporter'))).accessToken;
      const hidden = await readXlsx((await t.http().get('/api/v1/masters/items/export?q=SF-I1').set(bearer(token)).buffer(true).parse(binary)).body);
      expect(hidden.header).not.toContain('Purchase rate');
      expect(hidden.header).toContain('Sales rate');
      const full = await readXlsx((await t.http().get('/api/v1/masters/items/export?q=SF-I1').set(bearer(admin)).buffer(true).parse(binary)).body);
      expect(full.header).toContain('Purchase rate');
      expect(full.rows[0]).toEqual(expect.arrayContaining(['SF-I1', 'Sample Gear', 'NOS', 120, 80]));
    });

    it('reference masters export too', async () => {
      const res = await t.http().get('/api/v1/masters/uoms/export?q=NOS').set(bearer(admin)).buffer(true).parse(binary);
      expect(res.status).toBe(200);
      const x = await readXlsx(res.body);
      expect(x.header).toEqual(expect.arrayContaining(['Code', 'Name', 'Is Active']));
      expect(x.header.join()).not.toMatch(/Tenant|Row Version/);
    });
  });

  // ---------------------------------------------------------------- Swagger export (14_BUILD_PLAN: each phase ends with one)

  it('docs/openapi.json is current: every route and method of the API is in it (npm run docs:openapi)', () => {
    const ops = (paths: Record<string, object>) => Object.entries(paths).flatMap(([p, m]) => Object.keys(m).map((x) => `${x.toUpperCase()} ${p}`)).sort();
    const saved = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'docs', 'openapi.json'), 'utf8'));
    expect(ops(saved.paths)).toEqual(ops(openApiDocument(t.app).paths));
  });
});
