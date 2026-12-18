import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';

/**
 * 6f2 tenant sweep: a company that sends another company's document id, on a sample of routes across the sales,
 * dispatch, print and master modules, gets 404 and changes nothing. The id lookups in the services carry the company
 * in the query itself (tenant-scope.spec.ts fails when a new one does not), so this holds even if an earlier check
 * were skipped. Company B owns the data; company A is the foreign caller.
 */
describe('Tenant sweep: a foreign id on routes across modules (e2e)', () => {
  let w: World;
  let foreign: string; // company A's admin token
  let invoice: Doc;
  let orderId: string;
  let clearanceId: string;

  beforeAll(async () => {
    w = await aftersalesWorld('Sweep B Works');
    invoice = await w.sale([{ itemId: w.pump, qty: 1, listRate: 1000 }], { [w.pump]: ['SWEEP-0001'] });
    orderId = invoice.orderId as string;
    clearanceId = (await w.t.prisma.invoiceClearance.findFirstOrThrow({ where: { orderId } })).id;
    foreign = await otherCompany(w, 'Sweep A Works');
  });
  afterAll(() => w.t.close());

  const asA = () => w.api(foreign);
  const ownOrder = () => w.t.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  const ownInvoice = () => w.t.prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });

  it('B itself reads these (so the 404s below are the company check, not a wrong path)', async () => {
    for (const p of [`/orders/${orderId}`, `/dispatch/invoices/${invoice.id}`, `/masters/parties/${w.customer}`, `/masters/items/${w.pump}`]) {
      expect([p, (await w.api(w.maker).get(p)).status]).toEqual([p, 200]);
    }
  });

  it.each([
    ['an order', () => `/orders/${orderId}`],
    ['an invoice', () => `/dispatch/invoices/${invoice.id}`],
    ['a customer', () => `/masters/parties/${w.customer}`],
    ['an item', () => `/masters/items/${w.pump}`],
    ['the print of an order', () => `/print/orders/${orderId}`],
    ['the print of an invoice', () => `/print/invoices/${invoice.id}`],
  ])('reading %s of another company is 404', async (_what, path) => {
    expect((await asA().get(path())).status).toBe(404);
  });

  it('changing the payment status of another company\'s order is 404 and leaves it as it was', async () => {
    const before = await ownOrder();
    const res = await asA().put(`/orders/${orderId}/payment-status`, { rowVersion: before.rowVersion, paymentStatus: 'RECEIVED' });
    expect(res.status).toBe(404);
    const after = await ownOrder();
    expect([after.rowVersion, after.paymentStatus]).toEqual([before.rowVersion, before.paymentStatus]);
  });

  it('releasing another company\'s invoice clearance is 404 and leaves it as it was', async () => {
    const before = await w.t.prisma.invoiceClearance.findUniqueOrThrow({ where: { id: clearanceId } });
    const res = await asA().post(`/orders/invoice-clearance/${clearanceId}/release`, { rowVersion: before.rowVersion });
    expect(res.status).toBe(404);
    const after = await w.t.prisma.invoiceClearance.findUniqueOrThrow({ where: { id: clearanceId } });
    expect([after.rowVersion, after.status]).toEqual([before.rowVersion, before.status]);
  });

  it('acting on another company\'s invoice (submit, serials) is 404 and leaves it as it was', async () => {
    const before = await ownInvoice();
    expect((await asA().post(`/dispatch/invoices/${invoice.id}/submit`, { rowVersion: before.rowVersion })).status).toBe(404);
    expect((await asA().put(`/dispatch/invoices/${invoice.id}/serials`, { rowVersion: before.rowVersion, lines: [] })).status).toBe(404);
    const after = await ownInvoice();
    expect([after.rowVersion, after.status]).toEqual([before.rowVersion, before.status]);
  });

  it('a document of company A cannot be built on company B\'s customer, item or order', async () => {
    const order = await asA().post('/orders', { docDate: '2026-07-01', deliveryDate: '2026-09-15', partyId: w.customer, poNo: 'PO-SWEEP', poDate: '2026-06-28', orderType: 'PR_STD', lines: [{ itemId: w.pump, qty: 1, listRate: 1000 }] });
    expect([400, 404]).toContain(order.status);
    const inv = await asA().post('/dispatch/invoices', { orderId, invoiceType: 'GST_TAX', docDate: '2026-07-20', lines: [] });
    expect([400, 404]).toContain(inv.status);
    expect(await w.t.prisma.order.count({ where: { poNo: 'PO-SWEEP' } })).toBe(0);
    expect(await w.t.prisma.invoice.count({ where: { orderId } })).toBe(1);
  });
});
