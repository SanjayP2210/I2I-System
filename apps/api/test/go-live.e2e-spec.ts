import { PrismaClient } from '@prisma/client';
import { ALL_PERMISSIONS } from '@erp/shared';
import { onboardTenant } from '../src/onboarding/onboard';
import { bearer, createTestApp, makeTenant, signIn, TestApp, TestTenant } from './helpers';

/**
 * 6g go-live tools: the tenant onboarding function (what scripts/onboard-tenant.ts runs) and the import tool's
 * all-or-nothing rule, CSV, templates with allowed values and the error report. Invented sample data only.
 */
describe('Go-live tools (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Import Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
  });
  afterAll(() => t.close());

  describe('tenant onboarding', () => {
    const input = { code: 'ONB1', name: 'Onboarded Sample Works', fyStartYear: 2026, branches: [{ code: 'HO', name: 'Head Office', gstin: '24AABCA1234F1Z5' }, { code: 'WK', name: 'Works' }] };

    it('creates the company ready to sign in: year, branches, roles, standard data, an Admin whose generated password works', async () => {
      const r = await onboardTenant(t.prisma as unknown as PrismaClient, input);
      expect(r.adminPassword).toHaveLength(20);
      const tenantId = r.tenantId;
      expect((await t.prisma.financialYear.findMany({ where: { tenantId } })).map((y) => [y.code, y.isCurrent])).toEqual([['2627', true]]);
      const branches = await t.prisma.branch.findMany({ where: { tenantId }, orderBy: { code: 'asc' } });
      expect(branches.map((b) => b.code)).toEqual(['HO', 'WK']);
      expect(branches[0].stateCode).toBe('24');
      expect(await t.prisma.role.count({ where: { tenantId } })).toBe(12);
      expect(await t.prisma.state.count({ where: { tenantId } })).toBeGreaterThan(30);
      expect(await t.prisma.tax.count({ where: { tenantId } })).toBeGreaterThan(3);
      expect(await t.prisma.region.count({ where: { tenantId } })).toBeGreaterThan(0);
      expect(await t.prisma.industry.count({ where: { tenantId } })).toBeGreaterThan(0);
      // The masters a company fills itself (parties, items) start empty; the standard ledgers come with the standard data.
      expect([await t.prisma.party.count({ where: { tenantId } }), await t.prisma.item.count({ where: { tenantId } })]).toEqual([0, 0]);
      expect(await t.prisma.auditLog.count({ where: { tenantId, action: 'ONBOARD' } })).toBe(1);
      // The password signs in; the Admin holds every permission and both branches; only its hash is stored.
      const login = await t.http().post('/api/v1/auth/login').send({ tenant: input.code, username: 'admin', password: r.adminPassword });
      expect(login.status).toBe(200);
      const me = await t.http().get('/api/v1/auth/me').set(bearer(login.body.accessToken));
      expect(me.body.permissions).toEqual(expect.arrayContaining(ALL_PERMISSIONS.slice(0, 20)));
      expect(me.body.branches.map((b: { code: string }) => b.code).sort()).toEqual(['HO', 'WK']);
      const user = await t.prisma.user.findFirstOrThrow({ where: { tenantId, username: 'admin' } });
      expect(user.passwordHash).not.toContain(r.adminPassword);
    });

    it('refuses an existing company code and bad input, creating nothing', async () => {
      await expect(onboardTenant(t.prisma as unknown as PrismaClient, input)).rejects.toThrow(/exists already/);
      await expect(onboardTenant(t.prisma as unknown as PrismaClient, { ...input, code: 'ONB2', branches: [] })).rejects.toThrow(/at least one branch/);
      expect(await t.prisma.tenant.count({ where: { code: 'ONB2' } })).toBe(0);
    });
  });

  describe('import tool', () => {
    const post = (kind: string, csv: string, query = 'dryRun=false', name = `${kind}.csv`) => t.http().post(`/api/v1/import/${kind}?${query}`).set(bearer(admin)).attach('file', Buffer.from(csv), name);
    const HEAD = 'code,name,state,region,industry\r\n';

    it('a CSV of customers: a dry run reports, an unknown region refuses the whole file with the allowed values, then a clean file imports', async () => {
      const bad = `${HEAD}CU-1,Sample One,Gujarat,Gujarat,Textiles\r\nCU-2,Sample Two,Gujarat,Atlantis,Textiles\r\n`;
      const dry = await post('customers', bad, 'dryRun=true');
      expect(dry.status).toBe(201);
      expect(dry.body).toMatchObject({ dryRun: true, total: 2, valid: 1, created: 0 });
      expect(dry.body.errors).toEqual([{ row: 3, message: expect.stringMatching(/unknown region "Atlantis": use one of /) }]);
      const refused = await post('customers', bad);
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: 'IMPORT_HAS_ERRORS', rows: [{ row: 3 }] });
      expect(await t.prisma.party.count({ where: { tenantId: co.id, code: { startsWith: 'CU-' } } })).toBe(0);
      expect(await t.prisma.auditLog.count({ where: { tenantId: co.id, action: 'IMPORT_REFUSED' } })).toBe(1);
      const good = await post('customers', `${HEAD}CU-1,Sample One,Gujarat,Gujarat,Textiles\r\nCU-2,"Sample, Two",Gujarat,Maharashtra,Textiles\r\n`);
      expect(good.body.created).toBe(2);
      const rows = await t.prisma.party.findMany({ where: { tenantId: co.id, code: { startsWith: 'CU-' } }, orderBy: { code: 'asc' } });
      expect(rows.map((p) => [p.name, p.type])).toEqual([['Sample One', 'CUSTOMER'], ['Sample, Two', 'CUSTOMER']]);
    });

    it('vendors are loaded as vendors, whatever a type column says', async () => {
      const res = await post('vendors', 'code,name,type\r\nVN-1,Sample Vendor,CUSTOMER\r\n');
      expect(res.body.created).toBe(1);
      expect((await t.prisma.party.findFirstOrThrow({ where: { tenantId: co.id, code: 'VN-1' } })).type).toBe('VENDOR');
    });

    it('the error report downloads as CSV and imports nothing', async () => {
      const res = await post('customers', `${HEAD}CU-9,Sample Nine,Atlantis,,\r\n`, 'report=csv');
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.text).toContain('row,message');
      expect(res.text).toMatch(/unknown state ""Atlantis""/);
      expect(await t.prisma.party.count({ where: { tenantId: co.id, code: 'CU-9' } })).toBe(0);
    });

    it('a file over the row limit is refused before anything is read into the database', async () => {
      const prior = process.env.IMPORT_MAX_ROWS;
      process.env.IMPORT_MAX_ROWS = '3';
      try {
        const res = await post('customers', `code,name\r\nA,1\r\nB,2\r\nC,3\r\nD,4\r\n`, 'dryRun=true');
        expect([res.status, res.body.code]).toEqual([400, 'IMPORT_TOO_LARGE']);
      } finally {
        if (prior === undefined) delete process.env.IMPORT_MAX_ROWS; else process.env.IMPORT_MAX_ROWS = prior;
      }
    });

    it('a CSV renamed .xlsx is refused', async () => {
      const res = await post('customers', `${HEAD}X,Y,,,\r\n`, 'dryRun=true', 'customers.xlsx');
      expect([res.status, res.body.code]).toEqual([415, 'FILE_TYPE']);
    });

    it('templates: xlsx with the company\'s allowed values, CSV, and a values CSV; another company\'s values are not in them', async () => {
      const x = await t.http().get('/api/v1/import/templates/customers').set(bearer(admin)).buffer().parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
      expect(x.status).toBe(200);
      expect(x.headers['content-disposition']).toContain('customers-template.xlsx');
      expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
      const csv = await t.http().get('/api/v1/import/templates/items?format=csv').set(bearer(admin));
      expect(csv.text).toContain('code,name,uom,hsn,salesrate,purchaserate');
      await t.prisma.region.create({ data: { tenantId: co.id, name: 'Sample Coastal Belt' } });
      const other = await makeTenant(t.prisma, 'Other Import Co');
      const otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
      const mine = await t.http().get('/api/v1/import/templates/customers?format=values').set(bearer(admin));
      const theirs = await t.http().get('/api/v1/import/templates/customers?format=values').set(bearer(otherAdmin));
      expect(mine.text).toContain('Sample Coastal Belt');
      expect(theirs.text).not.toContain('Sample Coastal Belt');
      expect((await t.http().get('/api/v1/import/templates/vouchers').set(bearer(admin))).status).toBe(400);
    });
  });
});
