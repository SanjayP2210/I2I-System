import { ScheduledJobsService } from '../src/jobs/jobs.service';
import { bearer, createTestApp, makeRole, makeTenant, makeUser, signIn, TestApp, TestTenant } from './helpers';

type Doc = Record<string, any>;

/**
 * Phase 6d: scheduled jobs of a company through the FAKE email provider. Switches and limits (rights, rowVersion), a run
 * by hand and one on schedule (once a day), escalation to the reporting head, the repeat period, the run log, approvals,
 * low stock and warranty, and that one company never sees or mails another's data.
 */
describe('Scheduled jobs (6d, e2e)', () => {
  let t: TestApp;
  let co: TestTenant; let other: TestTenant;
  let admin: string; let otherAdmin: string; let sales: string;
  let rep: string; let head: string;
  const api = (token: string) => {
    const H = { ...bearer(token), 'X-Branch': 'HO', 'X-FY': '2627' };
    return { get: (p: string) => t.http().get(`/api/v1${p}`).set(H), post: (p: string, b: object = {}) => t.http().post(`/api/v1${p}`).set(H).send(b), put: (p: string, b: object) => t.http().put(`/api/v1${p}`).set(H).send(b) };
  };
  const finished = async (id: string): Promise<Doc> => {
    for (let i = 0; i < 200; i++) { const r = await t.prisma.jobRun.findUniqueOrThrow({ where: { id } }); if (!['QUEUED', 'RUNNING'].includes(r.status)) return r; await new Promise((x) => setTimeout(x, 50)); }
    throw new Error('The run did not finish');
  };
  const run = async (job: string): Promise<Doc> => { const r = await api(admin).post(`/scheduled-jobs/${job}/run`); expect([r.status, r.body.code]).toEqual([200, undefined]); return finished(r.body.id); };
  const mails = (tenantId: string, job: string) => t.prisma.message.findMany({ where: { tenantId, jobKey: { startsWith: `${job}|` } }, orderBy: { createdAt: 'asc' } });
  const daysAgo = (n: number) => new Date(Date.parse(new Date().toISOString().slice(0, 10)) - n * 86_400_000);

  beforeAll(async () => {
    t = await createTestApp();
    co = await makeTenant(t.prisma, 'Jobs Co');
    other = await makeTenant(t.prisma, 'Other Jobs Co');
    for (const c of [co, other]) {
      const s = await t.prisma.tenant.findUniqueOrThrow({ where: { id: c.id } });
      await t.prisma.tenant.update({ where: { id: c.id }, data: { settings: { ...(s.settings as object), messaging: { emailProvider: 'FAKE', emailFrom: 'erp@sample.test' } } } });
    }
    admin = (await signIn(t, co.code, co.admin)).accessToken;
    otherAdmin = (await signIn(t, other.code, other.admin)).accessToken;
    const top = await makeUser(t.prisma, co.id, [co.roles.owner], 'owner');
    const h = await makeUser(t.prisma, co.id, [co.roles.sales], 'head');
    const r = await makeUser(t.prisma, co.id, [co.roles.sales], 'rep');
    head = h.id; rep = r.id;
    sales = (await signIn(t, co.code, r)).accessToken;
    await t.prisma.user.update({ where: { id: h.id }, data: { email: 'head@sample.test', reportsToId: top.id } });
    await t.prisma.user.update({ where: { id: r.id }, data: { email: 'rep@sample.test', reportsToId: h.id } });
    // Two overdue bills of the rep's customer, and one in the other company.
    for (const [c, owner, list] of [[co, r.id, [['S-5', 5], ['S-40', 40]]], [other, null, [['X-40', 40]]]] as const) {
      const party = await t.prisma.party.create({ data: { tenantId: c.id, code: 'C-JOB', name: `Sample Jobs Buyer ${c.code}`, type: 'CUSTOMER', marketingUserId: owner } });
      const ledger = await t.prisma.ledger.findFirstOrThrow({ where: { tenantId: c.id, code: 'DEBTORS' } });
      for (const [docNo, days] of list) await t.prisma.openItem.create({ data: { tenantId: c.id, branchId: c.branchId, fyCode: '2627', partyId: party.id, ledgerId: ledger.id, docType: 'dis.invoice', docId: party.id.slice(0, -2) + String(days).padStart(2, '0'), docNo, docDate: daysAgo(days), dueDate: daysAgo(days), amount: 1000 } });
    }
  });
  afterAll(() => t.close());

  it('every job starts off with its defaults; saved with rowVersion and checked limits; Admin only', async () => {
    const list = (await api(admin).get('/scheduled-jobs')).body.items as Doc[];
    expect(list).toHaveLength(5);
    expect(list.every((j) => !j.enabled && j.rowVersion === 0 && j.lastRun === null)).toBe(true);
    const path = '/scheduled-jobs/RECEIVABLE_REMINDERS';
    expect((await api(admin).put(path, { enabled: true, runAtHour: 0, values: { headAfter: 90 }, rowVersion: 0 })).body.fieldErrors[0].field).toBe('params.headAfter');
    const saved = await api(admin).put(path, { enabled: true, runAtHour: 0, values: { repeatDays: 5 }, rowVersion: 0 });
    expect([saved.status, saved.body.enabled, saved.body.values.repeatDays, saved.body.rowVersion]).toEqual([200, true, 5, 1]);
    expect((await api(admin).put(path, { enabled: false, runAtHour: 0, rowVersion: 0 })).status).toBe(409);
    expect((await api(admin).put('/scheduled-jobs/NOPE', { enabled: true, runAtHour: 0, rowVersion: 0 })).status).toBe(404);
    for (const r of [await api(sales).get('/scheduled-jobs'), await api(sales).put(path, { enabled: true, runAtHour: 0, rowVersion: 1 }), await api(sales).post(`${path}/run`)]) expect(r.status).toBe(403);
    expect(((await api(otherAdmin).get('/scheduled-jobs')).body.items as Doc[]).every((j) => !j.enabled)).toBe(true);
  });

  it('the schedule runs a job once a day; the older bill is escalated to the reporting head; each mail is in the log', async () => {
    const svc = t.app.get(ScheduledJobsService);
    const now = new Date();
    await svc.tick(now);
    await svc.tick(now);
    const runs = await t.prisma.jobRun.findMany({ where: { tenantId: co.id } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ job: 'RECEIVABLE_REMINDERS', trigger: 'SCHEDULE' });
    expect(await finished(runs[0].id)).toMatchObject({ status: 'DONE', found: 2, messages: 2, skippedNoAddress: 0 });
    const sent = await mails(co.id, 'RECEIVABLE_REMINDERS');
    const of = (id: string) => sent.find((m) => m.jobKey === `RECEIVABLE_REMINDERS|${id}`)!;
    expect(of(rep)).toMatchObject({ address: 'rep@sample.test', subject: 'Overdue receivables: 2 bill(s), Rs 2,000.00', provider: 'FAKE' });
    expect(of(head).body).toContain('S-40');
    expect(of(head).body).not.toContain('S-5,');
    expect(JSON.stringify(sent)).not.toContain('X-40');
    expect(await mails(other.id, 'RECEIVABLE_REMINDERS')).toEqual([]);
    expect(await t.prisma.jobRun.count({ where: { tenantId: other.id } })).toBe(0);
  });

  it('run now works while the job is off, leaves out who was told within the repeat days, and is audited', async () => {
    const again = await run('RECEIVABLE_REMINDERS');
    expect(again).toMatchObject({ status: 'DONE', trigger: 'MANUAL', found: 2, messages: 0, skippedRecent: 2, requestedBy: co.admin.id });
    expect(await t.prisma.auditLog.count({ where: { entityId: again.id, action: { in: ['RUN', 'RUN_DONE'] } } })).toBe(2);
    const log = (await api(admin).get('/scheduled-jobs/runs?job=RECEIVABLE_REMINDERS')).body;
    expect(log.total).toBe(2);
    expect(log.items[0]).toMatchObject({ trigger: 'MANUAL', jobLabel: 'Overdue receivable reminders' });
    expect(((await api(admin).get('/scheduled-jobs')).body.items as Doc[]).find((j) => j.code === 'RECEIVABLE_REMINDERS')!.lastRun.id).toBe(again.id);
    expect((await api(otherAdmin).get('/scheduled-jobs/runs')).body.total).toBe(0);
  });

  it('approvals, low stock, warranty and the digest reach the right people', async () => {
    // An approver of journals with one waiting; a buyer of the branch; an item below its minimum; a machine with 10 days of warranty.
    const approver = await makeUser(t.prisma, co.id, [await makeRole(t.prisma, co.id, ['acc.journal.view', 'acc.journal.approve'])], 'approver');
    const buyer = await makeUser(t.prisma, co.id, [co.roles.purchase], 'buyer');
    for (const [u, email] of [[approver, 'approver@sample.test'], [buyer, 'buyer@sample.test']] as const) await t.prisma.user.update({ where: { id: u.id }, data: { email } });
    const vt = await t.prisma.voucherType.findFirstOrThrow({ where: { tenantId: co.id, code: 'JV' } });
    await t.prisma.accVoucher.create({ data: { tenantId: co.id, branchId: co.branchId, fyCode: '2627', voucherTypeId: vt.id, docDate: daysAgo(5), status: 'SB', adjustReason: 'Sample', totalDebit: 10, totalCredit: 10, enteredBy: co.admin.id, submittedAt: daysAgo(5) } });
    const item = await t.prisma.item.create({ data: { tenantId: co.id, code: 'LOW-1', name: 'Sample low item', uomId: co.uomId } });
    const godown = await t.prisma.godown.create({ data: { tenantId: co.id, branchId: co.branchId, code: 'MAIN-J', name: 'Sample store' } });
    await t.prisma.itemStockLevel.create({ data: { tenantId: co.id, itemId: item.id, godownId: godown.id, minQty: 5, maxQty: 10 } });
    const party = await t.prisma.party.findFirstOrThrow({ where: { tenantId: co.id, code: 'C-JOB' } });
    const challan = await t.prisma.challan.create({
      data: { tenantId: co.id, branchId: co.branchId, fyCode: '2627', docDate: daysAgo(300), challanType: 'SAMPLE', partyId: party.id, status: 'DR', lines: { create: [{ tenantId: co.id, seq: 1, itemId: item.id, uomId: co.uomId, qty: 1, rate: 0, amount: 0 }] } }, include: { lines: true },
    });
    await t.prisma.dispatchSerial.create({ data: { challanLineId: challan.lines[0].id, tenantId: co.id, branchId: co.branchId, fyCode: '2627', itemId: item.id, serialNo: 'JOB-SN-1', partyId: party.id, warrantyStart: daysAgo(300), warrantyEnd: daysAgo(-10) } });

    expect(await run('APPROVAL_REMINDERS')).toMatchObject({ status: 'DONE', found: 1 });
    expect((await mails(co.id, 'APPROVAL_REMINDERS')).map((m) => m.address)).toContain('approver@sample.test');
    expect(await run('MIN_STOCK_ALERTS')).toMatchObject({ status: 'DONE', found: 1 });
    const stock = (await mails(co.id, 'MIN_STOCK_ALERTS')).find((m) => m.address === 'buyer@sample.test')!;
    expect(stock.body).toContain('LOW-1 Sample low item: 0 NOS in stock, minimum 5');
    expect(await run('WARRANTY_EXPIRY')).toMatchObject({ status: 'DONE', found: 1 });
    expect((await mails(co.id, 'WARRANTY_EXPIRY')).find((m) => m.address === 'rep@sample.test')!.body).toContain('serial JOB-SN-1');
    expect((await run('DAILY_DIGEST')).status).toBe('DONE');
    const digest = await mails(co.id, 'DAILY_DIGEST');
    expect(digest.find((m) => m.address === 'rep@sample.test')!.body).toContain('Overdue bills: 2, Rs 2,000.00');
    expect(digest.find((m) => m.address === 'buyer@sample.test')!.body).toContain('Items below minimum stock: 1');
    expect(digest.find((m) => m.address === 'buyer@sample.test')!.body).not.toContain('Overdue bills'); // not theirs to see
  });

  it('without an email provider a run fails and says why', async () => {
    const s = await t.prisma.tenant.findUniqueOrThrow({ where: { id: co.id } });
    await t.prisma.tenant.update({ where: { id: co.id }, data: { settings: { ...(s.settings as object), messaging: { emailProvider: '' } } } });
    expect(await run('DAILY_DIGEST')).toMatchObject({ status: 'FAILED', error: expect.stringContaining('No Email provider'), messages: 0 });
  });
});
