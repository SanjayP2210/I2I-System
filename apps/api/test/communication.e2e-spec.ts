import { aftersalesWorld, Doc, expectDocumentRules, otherCompany, World } from './aftersales-setup';

/**
 * Phase 5 slice 5g: templates, the message log and bulk messages, with the fake provider only (nothing leaves). The
 * queue (BullMQ when REDIS_URL is set, else in-process), retries and Send again, recipients left out, document rules
 * of a bulk message, provider refusal in production, scope and permissions. Sample data only.
 */
describe('Communication (e2e)', () => {
  let w: World;
  let email: Doc;
  let promo: Doc;
  const TPL = '/communication/templates';
  const MSG = '/communication/messages';
  const BULK = '/communication/bulk';
  const settings = async (messaging: object) => {
    const s = (await w.api(w.maker).get('/settings')).body;
    const r = await w.api(w.maker).put('/settings', { messaging: { ...s.messaging, ...messaging }, rowVersion: s.rowVersion });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  };
  const settled = async (where: object, count: number) => {
    for (let i = 0; i < 100; i++) {
      const rows = await w.t.prisma.message.findMany({ where: { tenantId: w.co.id, ...where }, orderBy: { address: 'asc' } });
      if (rows.length >= count && rows.every((r) => r.status !== 'QUEUED')) return rows;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('messages still queued');
  };
  const party = (code: string, data: object) => w.t.prisma.party.create({ data: { tenantId: w.co.id, code, name: `Sample ${code}`, type: 'CUSTOMER', ...data } });

  beforeAll(async () => {
    w = await aftersalesWorld('Communication Co');
    await w.t.prisma.party.update({ where: { id: w.customer }, data: { email: 'Buyer@Example.com', phone: '+91 98765 43210' } });
    await party('MAIL2', { email: 'second@example.com' });
    await party('MAIL3', { email: 'second@example.com' }); // the same address again
    await party('NOPROMO', { email: 'quiet@example.com', noPromotions: true });
    await party('OLD', { email: 'old@example.com', isActive: false });
  });
  afterAll(() => w.t.close());

  it('templates: checked, unique code, fixed channel, stale rowVersion, no other company', async () => {
    const t = { code: 'hello', name: 'Hello', channel: 'EMAIL', purpose: 'TRANSACTIONAL', subject: 'Hello {{party_name}}', body: 'From {{company}} on {{date}}' };
    const r = await w.api(w.maker).post(TPL, t);
    expect(r.status).toBe(201);
    email = r.body;
    expect((await w.api(w.maker).post(TPL, t)).body.code).toBe('CODE_EXISTS');
    expect((await w.api(w.maker).post(TPL, { ...t, code: 'bad', body: '{{salary}}' })).body.code).toBe('TEMPLATE_INVALID');
    expect((await w.api(w.maker).put(`${TPL}/${email.id}`, { ...t, channel: 'SMS', subject: undefined, rowVersion: email.rowVersion })).body.code).toBe('CHANNEL_FIXED');
    expect((await w.api(w.maker).put(`${TPL}/${email.id}`, { ...t, rowVersion: email.rowVersion + 3 })).status).toBe(409);
    expect((await w.api(await otherCompany(w, 'Other Mail Co')).get(`${TPL}/${email.id}`)).status).toBe(404);
    promo = (await w.api(w.maker).post(TPL, { ...t, code: 'news', name: 'News', purpose: 'PROMOTIONAL', subject: 'News for {{party_name}}' })).body;
  });

  it('one message: refused without a provider; queued, sent by the fake provider, logged and audited', async () => {
    expect((await w.api(w.maker).post(MSG, { templateId: email.id, partyId: w.customer })).body.code).toBe('PROVIDER_NOT_SET');
    await settings({ emailProvider: 'FAKE', smsProvider: 'FAKE_FAIL', maxAttempts: 2, emailFrom: 'erp@example.com', emailFromName: 'Sample', smsSenderId: 'SAMPLE' });
    const r = await w.api(w.maker).post(MSG, { templateId: email.id, partyId: w.customer });
    expect(r.status).toBe(201);
    const [m] = await settled({ id: r.body.id }, 1);
    expect(m).toMatchObject({ status: 'SENT', address: 'buyer@example.com', subject: 'Hello Sample Aftersales Buyer', attempts: 1, providerRef: expect.stringMatching(/^TEST-/) });
    expect(await w.t.prisma.auditLog.count({ where: { entityId: m.id, action: { in: ['QUEUE', 'SENT'] } } })).toBe(2);
    expect((await w.api(w.maker).post(MSG, { templateId: email.id, partyId: w.other })).body.code).toBe('RECIPIENT_REFUSED');
  });

  it('a failing provider: retried, marked failed, then sent again by a user', async () => {
    const sms = (await w.api(w.maker).post(TPL, { code: 'sms', name: 'Sample SMS', channel: 'SMS', purpose: 'TRANSACTIONAL', body: 'Hello {{party_name}}' })).body;
    const r = await w.api(w.maker).post(MSG, { templateId: sms.id, partyId: w.customer });
    const [m] = await settled({ id: r.body.id }, 1);
    expect(m).toMatchObject({ status: 'FAILED', address: '9876543210', attempts: 2, error: expect.stringMatching(/not reachable/) });
    await settings({ smsProvider: 'FAKE' });
    expect((await w.api(w.maker).post(`${MSG}/${m.id}/retry`, { rowVersion: m.rowVersion + 5 })).status).toBe(409);
    expect((await w.api(w.maker).post(`${MSG}/${m.id}/retry`, { rowVersion: m.rowVersion })).status).toBe(200);
    const [again] = await settled({ id: m.id }, 1);
    expect(again.status).toBe('SENT');
    expect((await w.api(w.maker).post(`${MSG}/${m.id}/retry`, { rowVersion: again.rowVersion })).body.code).toBe('INVALID_STATUS');
  });

  it('bulk: the preview says who is left out and why; document rules; the approval sends one message each', async () => {
    const body = { docDate: '2026-09-01', templateId: promo.id, audience: { partyType: 'CUSTOMER' } };
    const p = (await w.api(w.maker).post(`${BULK}/preview`, body)).body;
    expect(p).toMatchObject({ recipients: 2, subject: 'News for Sample Aftersales Buyer' });
    expect(p.skippedSample.map((s: Doc) => s.reason).sort()).toEqual(['Asked for no promotional messages', 'No valid email address', 'Same address as another party']);
    const d = await w.api(w.maker).post(BULK, body);
    expect(d.body).toMatchObject({ status: 'DR', recipientCount: 2, docNo: expect.stringMatching(/\/BM\/\d{5}\/2627$/) });
    const rejected = await expectDocumentRules(w, BULK, d.body, body);
    expect(await w.t.prisma.message.count({ where: { bulkId: d.body.id } })).toBe(0);
    const s = await w.act(w.maker, BULK, rejected, 'submit');
    expect((await w.api(w.checker).get('/my-work')).body.groups.find((g: Doc) => g.type === 'sys.bulk_message').items[0].id).toBe(s.id);
    const a = await w.act(w.checker, BULK, s, 'approve');
    expect(a.status).toBe('AU');
    const sent = await settled({ bulkId: a.id }, 2);
    expect(sent.map((m) => [m.address, m.status])).toEqual([['buyer@example.com', 'SENT'], ['second@example.com', 'SENT']]);
    expect((await w.api(w.maker).get(`${BULK}/${a.id}`)).body.progress).toEqual({ SENT: 2 });
    expect((await w.api(w.maker).get(`${MSG}?bulkId=${a.id}`)).body.total).toBe(2);
  });

  it('the company\'s limit; production refuses the test provider; nothing is queued then', async () => {
    const body = { docDate: '2026-09-01', templateId: email.id, audience: { partyType: 'ALL' } };
    await settings({ bulkMaxRecipients: 1 });
    expect((await w.api(w.maker).post(BULK, body)).body.code).toBe('AUDIENCE_REFUSED');
    await settings({ bulkMaxRecipients: 1000 });
    const was = process.env.NODE_ENV;
    const before = await w.t.prisma.message.count({ where: { tenantId: w.co.id } });
    process.env.NODE_ENV = 'production';
    try {
      expect((await w.api(w.maker).post(MSG, { templateId: email.id, partyId: w.customer })).body.code).toBe('PROVIDER_NOT_SET');
      expect((await w.api(w.maker).post(BULK, body)).body.code).toBe('PROVIDER_NOT_SET');
    } finally { process.env.NODE_ENV = was; }
    expect(await w.t.prisma.message.count({ where: { tenantId: w.co.id } })).toBe(before);
  });

  it('scope and permissions: another branch and company see no messages; Sales sends, does not approve; Stores has no access', async () => {
    expect((await w.api(w.checker, 'WK').get(MSG)).body.total).toBe(0);
    expect((await w.api(await otherCompany(w, 'Third Mail Co')).get(MSG)).body.total).toBe(0);
    const stranger = await w.seeded('sales'); // Sales scope: a customer that is not theirs is not found
    expect((await w.api(stranger).post(MSG, { templateId: email.id, partyId: w.customer })).status).toBe(404);
    const sales = await w.salesOfCustomer();
    expect((await w.api(sales).post(MSG, { templateId: email.id, partyId: w.customer })).status).toBe(201);
    const d = (await w.api(sales).post(BULK, { docDate: '2026-09-01', templateId: email.id, audience: { partyType: 'CUSTOMER', partyIds: [w.customer] } })).body;
    expect(d.recipientCount).toBe(1);
    const s = await w.act(sales, BULK, d, 'submit');
    expect((await w.api(sales).post(`${BULK}/${s.id}/approve`, { rowVersion: s.rowVersion })).status).toBe(403);
    expect((await w.api(await w.seeded('stores')).get(MSG)).status).toBe(403);
    await settled({}, 1);
  });
});
