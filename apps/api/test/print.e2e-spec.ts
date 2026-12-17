import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';

/**
 * Phase 6b: printed documents. An issued invoice downloads as a valid, non-empty PDF under the company's letterhead; the
 * print key, the company, the branch and the Sales scope are checked; each print is audited. The print profile keeps
 * rowVersion and refuses a bad logo. Every report export also comes as a PDF.
 */
describe('Print layouts and PDFs (6b, e2e)', () => {
  let w: World;
  let inv: Doc;
  const pdf = (token: string, path: string, branch?: string) => w.api(token, branch).get(path).buffer(true).parse((r: NodeJS.ReadableStream, cb: (e: null, b: Buffer) => void) => { const c: Buffer[] = []; r.on('data', (x: Buffer) => c.push(x)); r.on('end', () => cb(null, Buffer.concat(c))); });
  // A one-pixel PNG.
  const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  beforeAll(async () => {
    w = await aftersalesWorld('Print Co');
    inv = await w.sale([{ itemId: w.pump, qty: 2, listRate: 1000 }, { itemId: w.valve, qty: 1, listRate: 250 }], { [w.pump]: ['PR-1', 'PR-2'] });
  });
  afterAll(() => w.t.close());

  it('the print profile: saved with rowVersion, checked, audited; only Settings rights', async () => {
    const first = (await w.api(w.maker).get('/settings/print-profile')).body;
    expect(first).toMatchObject({ legalName: '', logo: null, rowVersion: 0 });
    const body = { legalName: 'Sample Print Works', address: '1 Sample Road, Sample City', gstin: '24aaacs1234f1z5', bankName: 'Sample Bank', bankAccountNo: '000111222', bankIfsc: 'SAMP0000123', invoiceTerms: 'Sample terms', logo: LOGO, rowVersion: 0 };
    const saved = await w.api(w.maker).put('/settings/print-profile', body);
    expect([saved.status, saved.body.gstin, saved.body.rowVersion]).toEqual([200, '24AAACS1234F1Z5', 1]);
    expect(saved.body.logo).toBe(LOGO);
    expect((await w.api(w.maker).put('/settings/print-profile', body)).status).toBe(409);
    expect((await w.api(w.maker).put('/settings/print-profile', { ...body, rowVersion: 1, bankIfsc: 'X' })).body.fieldErrors[0].field).toBe('bankIfsc');
    expect((await w.api(w.maker).put('/settings/print-profile', { ...body, rowVersion: 1, logo: 'data:image/png;base64,AAAA' })).body.fieldErrors[0].field).toBe('logo');
    expect((await w.api(await w.seeded('billing')).put('/settings/print-profile', { ...body, rowVersion: 1 })).status).toBe(403);
    expect(await w.t.prisma.auditLog.count({ where: { tenantId: w.co.id, entity: 'sys.print_profile', action: 'UPDATE' } })).toBe(1);
  });

  it('an invoice downloads as a valid, non-empty PDF, and the print is audited', async () => {
    const res = await pdf(w.maker, `/print/invoices/${inv.id}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="invoices-.+\.pdf"$/);
    expect(res.body.length).toBeGreaterThan(2000);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(res.body.subarray(-8).toString()).toContain('%%EOF');
    expect(await w.t.prisma.auditLog.count({ where: { tenantId: w.co.id, entity: 'dis.invoice', entityId: inv.id, action: 'PRINT' } })).toBe(1);
  });

  it('the order of the sale and a quotation print too; a draft is marked in the audit by its status', async () => {
    expect((await pdf(w.maker, `/print/orders/${inv.orderId}`)).body.subarray(0, 5).toString()).toBe('%PDF-');
    const q = await w.api(w.maker).post('/sales/quotations', { docDate: '2026-07-01', partyId: w.customer, validUntil: '2026-08-01', terms: [{ term: 'Price', text: 'Sample terms' }], lines: [{ itemId: w.pump, qty: 1, listRate: 1000 }] });
    expect(q.status).toBe(201);
    expect((await pdf(w.maker, `/print/quotations/${q.body.id}`)).status).toBe(200);
    expect((await w.t.prisma.auditLog.findFirstOrThrow({ where: { entityId: q.body.id, action: 'PRINT' } })).after).toMatchObject({ status: 'DR' });
  });

  it('needs the print key; another company, branch or customer scope finds nothing', async () => {
    const viewer = await w.withKeys(['dis.invoice.view'], 'Invoice viewer');
    expect((await w.api(viewer).get(`/print/invoices/${inv.id}`)).status).toBe(403);
    expect((await w.api(await otherCompany(w, 'Other Print Co')).get(`/print/invoices/${inv.id}`)).status).toBe(404);
    expect((await w.api(w.maker, 'WK').get(`/print/invoices/${inv.id}`)).status).toBe(404);
    expect((await w.api(w.maker).get('/print/invoices/not-an-id')).status).toBe(400);
    // Sales prints its own parties' orders only.
    const stranger = await w.seeded('sales');
    expect((await w.api(stranger).get(`/print/quotations/${(await w.t.prisma.quotation.findFirstOrThrow({ where: { tenantId: w.co.id } })).id}`)).status).toBe(404);
  });

  it('a report exports as a PDF with the same key and audit as its Excel export', async () => {
    const res = await pdf(w.maker, '/accounts/books/trial-balance/export?format=pdf');
    expect([res.status, res.body.subarray(0, 5).toString()]).toEqual([200, '%PDF-']);
    expect((await w.t.prisma.auditLog.findFirstOrThrow({ where: { tenantId: w.co.id, entity: 'trial-balance', action: 'EXPORT' } })).after).toMatchObject({ format: 'pdf' });
    expect((await w.api(await w.seeded('stores')).get('/accounts/books/trial-balance/export?format=pdf')).status).toBe(403);
  });
});
