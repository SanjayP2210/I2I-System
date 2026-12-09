import * as ExcelJS from 'exceljs';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

/** A role that hides purchase_rate must never receive it (lists, records, audit log) and must not be able to write it. */
describe('Hidden fields (e2e)', () => {
  let t: TestApp;
  let co: TestTenant;
  let admin: string;
  let clerk: string;
  let clerkRole: string;
  let itemId: string;

  const dbItem = () => t.prisma.item.findUniqueOrThrow({ where: { id: itemId } });

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Hidden Co');
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    clerkRole = await makeRole(t.prisma, co.id, ['mst.item.view', 'mst.item.create', 'mst.item.edit', 'sys.audit.view'], { name: 'Clerk', hidden: ['purchase_rate'] });
    clerk = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [clerkRole], 'clerk'))).accessToken;
    const res = await t.http().post('/api/v1/masters/items').set(bearer(admin)).send({ code: 'HF-1', name: 'Sample Gear', uomId: co.uomId, salesRate: 100, purchaseRate: 60 });
    itemId = res.body.id;
  });
  afterAll(() => t.close());

  it('the admin sees the purchase rate', async () => {
    const res = await t.http().get(`/api/v1/masters/items/${itemId}`).set(bearer(admin));
    expect(Number(res.body.purchaseRate)).toBe(60);
  });

  it('the clerk does not receive it in the list or the record', async () => {
    const list = await t.http().get('/api/v1/masters/items?q=HF-1').set(bearer(clerk));
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).not.toHaveProperty('purchaseRate');
    const one = await t.http().get(`/api/v1/masters/items/${itemId}`).set(bearer(clerk));
    expect(one.body).not.toHaveProperty('purchaseRate');
    expect(Number(one.body.salesRate)).toBe(100);
  });

  it('the clerk cannot change it on update; other fields still save; the response hides it', async () => {
    const { rowVersion } = await dbItem();
    const res = await t.http().put(`/api/v1/masters/items/${itemId}`).set(bearer(clerk))
      .send({ rowVersion, code: 'HF-1', name: 'Sample Gear', uomId: co.uomId, salesRate: 99, purchaseRate: 1 });
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('purchaseRate');
    const row = await dbItem();
    expect(Number(row.purchaseRate)).toBe(60);
    expect(Number(row.salesRate)).toBe(99);
  });

  it('the clerk cannot set it on create', async () => {
    const res = await t.http().post('/api/v1/masters/items').set(bearer(clerk)).send({ code: 'HF-2', name: 'Sample Shaft', uomId: co.uomId, purchaseRate: 5 });
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('purchaseRate');
    const row = await t.prisma.item.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(Number(row.purchaseRate)).toBe(0);
  });

  it('the clerk does not receive it through the audit log either', async () => {
    const res = await t.http().get(`/api/v1/audit?entityId=${itemId}`).set(bearer(clerk));
    expect(res.status).toBe(200);
    expect(res.body.total).toBeGreaterThan(0);
    for (const r of res.body.items) {
      expect(r.before ?? {}).not.toHaveProperty('purchaseRate');
      expect(r.after ?? {}).not.toHaveProperty('purchaseRate');
    }
    // The admin's view of the same entries still has it, so the scrub is per viewer.
    const adminView = await t.http().get(`/api/v1/audit?entityId=${itemId}&action=CREATE`).set(bearer(admin));
    expect(adminView.body.items[0].after).toHaveProperty('purchaseRate');
  });

  it('un-hiding the field on the role shows it on the clerk\'s very next request', async () => {
    const role = (await t.http().get(`/api/v1/roles/${clerkRole}`).set(bearer(admin))).body;
    const upd = await t.http().put(`/api/v1/roles/${clerkRole}`).set(bearer(admin))
      .send({ rowVersion: role.rowVersion, name: 'Clerk', permissions: ['mst.item.view'], hiddenFields: [] });
    expect(upd.status).toBe(200);
    const one = await t.http().get(`/api/v1/masters/items/${itemId}`).set(bearer(clerk));
    expect(Number(one.body.purchaseRate)).toBe(60);
  });

  it('Role Master only accepts hidden fields from the catalog', async () => {
    const res = await t.http().post('/api/v1/roles').set(bearer(admin)).send({ name: 'Odd', permissions: [], hiddenFields: ['password_hash'] });
    expect(res.status).toBe(400);
  });

  /** An .xlsx file with a header row and the given rows. */
  async function workbook(header: string[], rows: (string | number)[][]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Items');
    ws.addRow(header);
    rows.forEach((r) => ws.addRow(r));
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  it('Excel import: a role that hides the purchase rate cannot load it from a spreadsheet', async () => {
    const importerRole = await makeRole(t.prisma, co.id, ['sys.import.view', 'sys.import.create'], { name: 'Importer', hidden: ['purchase_rate'] });
    const importer = (await signIn(t, co.code, await makeUser(t.prisma, co.id, [importerRole], 'importer'))).accessToken;
    const file = await workbook(['code', 'name', 'salesrate', 'purchaserate'], [['HF-X1', 'Sample Washer', 12, 7.5]]);
    const res = await t.http().post('/api/v1/import/items?dryRun=false').set(bearer(importer)).attach('file', file, 'items.xlsx');
    expect(res.status).toBe(201);
    expect(res.body.created).toBe(1);
    const row = await t.prisma.item.findFirstOrThrow({ where: { tenantId: co.id, code: 'HF-X1' } });
    expect(Number(row.salesRate)).toBe(12);
    expect(Number(row.purchaseRate)).toBe(0);
  });

  it('Excel import: a role that may see it loads it', async () => {
    const file = await workbook(['code', 'name', 'purchaserate'], [['HF-X2', 'Sample Bush', 9.1234]]);
    const res = await t.http().post('/api/v1/import/items?dryRun=false').set(bearer(admin)).attach('file', file, 'items.xlsx');
    expect(res.status).toBe(201);
    expect(Number((await t.prisma.item.findFirstOrThrow({ where: { tenantId: co.id, code: 'HF-X2' } })).purchaseRate)).toBe(9.1234);
  });

  it('Admin has no bypass: hidden fields set on the Admin role apply to Admin too', async () => {
    const roleId = co.roles.admin;
    const role = (await t.http().get(`/api/v1/roles/${roleId}`).set(bearer(admin))).body;
    const save = (hiddenFields: string[], rowVersion: number) => t.http().put(`/api/v1/roles/${roleId}`).set(bearer(admin))
      .send({ rowVersion, name: role.name, permissions: role.permissions.map((p: { permission: string }) => p.permission), hiddenFields });
    expect((await save(['purchase_rate'], role.rowVersion)).status).toBe(200);
    const one = await t.http().get(`/api/v1/masters/items/${itemId}`).set(bearer(admin));
    expect(one.body).not.toHaveProperty('purchaseRate');
    expect((await save([], role.rowVersion + 1)).status).toBe(200);
    expect(Number((await t.http().get(`/api/v1/masters/items/${itemId}`).set(bearer(admin))).body.purchaseRate)).toBe(60);
  });
});
