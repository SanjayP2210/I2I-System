import { aftersalesWorld, Doc, otherCompany, World } from './aftersales-setup';

/**
 * Phase 5 "done when" (14_BUILD_PLAN: after-sales and support modules work): one run through the after-sales chain,
 * through the API only, with sample data. A sale with serial numbers (warranty starts), a service request on one
 * machine, a free replacement of another (its free order and FOC invoice), a sales return of valves with QC and a
 * credit note, and a staff expense claim approved and paid through Accounts. Then stock, ledgers and open items must
 * agree, with figures worked out by hand from the sample amounts. Maker-checker on every step (one user enters,
 * another approves); another company sees none of it.
 *
 * Sample amounts (HO branch, year 2627, Gujarat to Gujarat so CGST and SGST at 9 %):
 *   sale        3 pumps x 1000 + 10 valves x 250 = 5500 + CGST 495 + SGST 495 = 6490 (Dr customer; Cr SALES, CGST-OUT, SGST-OUT)
 *   free order  pump CO-2 replaced free: order worth 0, FOC invoice 0, nothing posted
 *   return      4 valves x 250 = 1000 + 90 + 90 = 1180 credit note (the note starts at the 3 QC accepted, 885; Accounts adds the rejected one with a reason), settled on the invoice: the customer owes 5310
 *   QC          of the 4 valves 3 are accepted into fresh stock and 1 is rejected
 *   claim       1000 of travel: Dr TRAVEL, Cr the employee's account; Accounts pays 1000 from BANK, allocated
 */
describe('Phase 5 close-out: sale to sales return and credit note, staff claim paid, everything agrees (e2e)', () => {
  let w: World;
  let invoice: Doc;
  let request: Doc;
  let freeRequest: Doc;
  let freeInvoice: Doc;
  let ret: Doc;
  let note: Doc;
  let claim: Doc;
  let payment: Doc;
  let travel: string;
  let bank: string;
  const SRV = '/service/requests';
  const FR = '/service/free-replacements';
  const SRT = '/service/returns';
  const CV = '/expenses/cash-vouchers';
  const money = (n: unknown) => Math.round(Number(n ?? 0) * 100) / 100;
  const stock = async (itemId: string, stockType?: string) => {
    const s = await w.t.prisma.stockLedger.aggregate({ where: { tenantId: w.co.id, itemId, ...(stockType ? { stockType } : {}) }, _sum: { qtyIn: true, qtyOut: true } });
    return money(Number(s._sum.qtyIn ?? 0) - Number(s._sum.qtyOut ?? 0));
  };
  const ledgerOf = async (where: object) => (await w.t.prisma.ledger.findFirstOrThrow({ where: { tenantId: w.co.id, ...where } })).id;
  /** Debit less credit of a ledger over the whole company. */
  const balance = async (ledgerId: string) => {
    const s = await w.t.prisma.ledgerEntry.aggregate({ where: { tenantId: w.co.id, ledgerId }, _sum: { debit: true, credit: true } });
    return money(Number(s._sum.debit ?? 0) - Number(s._sum.credit ?? 0));
  };
  const until = async <T>(check: () => Promise<T | null | undefined>, ms = 15_000): Promise<T> => {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); }
    throw new Error('timed out waiting for the posting');
  };
  const get = async (path: string, token = w.maker): Promise<Doc> => {
    const r = await w.api(token).get(path);
    if (r.status !== 200) throw new Error(`GET ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const post = async (path: string, body: object, token = w.maker): Promise<Doc> => {
    const r = await w.api(token).post(path, body);
    if (r.status !== 201 && r.status !== 200) throw new Error(`POST ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };

  beforeAll(async () => {
    w = await aftersalesWorld('Phase 5 Close-out Co');
    travel = (await w.t.prisma.ledger.create({ data: { tenantId: w.co.id, code: 'TRAVEL', name: 'Sample Travel Expense', group: 'EXPENSE' } })).id;
    bank = await ledgerOf({ code: 'BANK' });
  });
  afterAll(() => w.t.close());

  it('1 sale and serial: the invoice is issued, posted and receivable; the machines have warranty', async () => {
    invoice = await w.sale([{ itemId: w.pump, qty: 3, listRate: 1000 }, { itemId: w.valve, qty: 10, listRate: 250 }], { [w.pump]: ['CO-1', 'CO-2', 'CO-3'] }, '2026-07-20');
    expect(invoice.status).toBe('AU');
    expect(money(invoice.invoiceTotal)).toBe(6490);
    const item = await until(() => w.t.prisma.openItem.findFirst({ where: { tenantId: w.co.id, docId: invoice.id } }));
    expect([item.side, money(item.amount)]).toEqual(['R', 6490]);
    expect([await stock(w.pump), await stock(w.valve)]).toEqual([-3, -10]);
    const reg = await get('/service/warranty?on=2026-09-01&q=CO-');
    expect(reg.items.map((r: Doc) => [r.serialNo, r.warranty]).sort()).toEqual([['CO-1', 'IN_WARRANTY'], ['CO-2', 'IN_WARRANTY'], ['CO-3', 'IN_WARRANTY']]);
    expect(reg.items[0].warrantyEnd.slice(0, 10)).toBe('2028-01-19'); // 18 months from the invoice date, less a day
  });

  it('2 service request on CO-1: found by its serial, in warranty, approved by another user, visited and closed', async () => {
    const found = (await get(`${SRV}/serial-lookup?serialNo=co-1&on=2026-09-01`)).items[0];
    expect(found).toMatchObject({ serialNo: 'CO-1', warranty: 'IN_WARRANTY' });
    const draft = await post(SRV, {
      docDate: '2026-09-01', partyId: w.customer, serialId: found.id, serviceType: 'NON_CHARGEABLE', serviceNature: 'BREAKDOWN', complaint: 'Sample pump trips', serviceById: w.makerId,
      visits: [{ fromDate: '2026-09-02', toDate: '2026-09-02', status: 'DONE', remarks: 'Relay reset' }],
    });
    expect(draft).toMatchObject({ warrantyStatus: 'IN_WARRANTY', estimatedCharges: '0' });
    request = await w.approve(SRV, draft);
    expect(request.status).toBe('AS');
    request = await w.act(w.maker, SRV, request, 'close', { closingRemarks: 'Pump runs normally', closedOn: new Date().toISOString().slice(0, 10) });
    expect(request.status).toBe('CL');
  });

  it('3 free replacement of CO-2: warranty checked, the approval makes the free order, its FOC invoice is worth nothing and posts nothing', async () => {
    const draft = await post(FR, { docDate: '2026-09-02', invoiceId: invoice.id, frType: 'WARRANTY', serviceRequestId: request.id, lines: [{ serialId: await w.serialId('CO-2'), qty: 1, description: 'Seal failed' }] });
    expect(draft).toMatchObject({ status: 'DR', totalValue: '1000', lines: [expect.objectContaining({ warrantyStatus: 'IN_WARRANTY' })] });
    freeRequest = await w.approve(FR, draft);
    expect(freeRequest.status).toBe('AU');
    const order = await w.t.prisma.order.findUniqueOrThrow({ where: { id: freeRequest.order.id } });
    expect([order.orderType, money(order.grandTotal)]).toEqual(['PR_FR', 0]);
    freeInvoice = await w.invoiceOrder(order.id, { invoiceType: 'FREE_REPLACEMENT', serials: { [w.pump]: ['CO-NEW-1'] } });
    expect(freeInvoice.docNo).toMatch(/^FOC\/2627\//);
    expect(money(freeInvoice.invoiceTotal)).toBe(0);
    expect((await w.t.prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('E');
    expect(await w.t.prisma.accVoucher.count({ where: { tenantId: w.co.id, sourceId: freeInvoice.id } })).toBe(0);
    expect(await w.t.prisma.openItem.count({ where: { tenantId: w.co.id, docId: freeInvoice.id } })).toBe(0);
    expect((await get(`${FR}/${freeRequest.id}`)).sentSerials.map((s: Doc) => s.serialNo)).toEqual(['CO-NEW-1']);
    expect(await stock(w.pump)).toBe(-4);
  });

  it('4 sales return of 4 valves: goods on QC hold at cost, QC accepts 3 and rejects 1, the credit note settles the receivable and reverses the GST', async () => {
    const valveLine = invoice.lines.find((l: Doc) => l.itemId === w.valve).id;
    ret = await w.approve(SRT, await post(SRT, { docDate: '2026-09-05', invoiceId: invoice.id, returnReason: 'QUALITY', decision: 'CREDIT', lines: [{ invoiceLineId: valveLine, qty: 4 }] }));
    ret = await w.act(w.maker, SRT, ret, 'receive', { godownId: w.godownId });
    const grn = await w.approve('/stores/grn', await get(`/stores/grn/${ret.grns[0].id}`));
    expect(grn.voucherType.code).toBe('SRN');
    expect([await stock(w.valve, 'QC_HOLD'), await stock(w.valve)]).toEqual([4, -6]);

    const reason = await w.t.prisma.rejectionReason.findFirstOrThrow({ where: { tenantId: w.co.id, isActive: true } });
    const type = await w.t.prisma.locationType.findFirstOrThrow({ where: { tenantId: w.co.id } });
    const rejected = await w.t.prisma.location.create({ data: { tenantId: w.co.id, godownId: w.godownId, code: 'REJ', name: 'Sample rejected bay', isRejected: true, locationTypeId: type.id } });
    const gam = await post('/quality/inward', { docDate: grn.docDate.slice(0, 10), grnId: grn.id, rejectedLocationId: rejected.id, lines: [{ grnLineId: grn.lines[0].id, acceptedQty: 3, rejectedQty: 1, rejectionReasonId: reason.id }] });
    await w.approve('/quality/inward', gam);
    expect([await stock(w.valve, 'QC_HOLD'), await stock(w.valve, 'FRESH'), await stock(w.valve, 'REJECTED'), await stock(w.valve)]).toEqual([0, -7, 1, -6]);

    ret = await w.act(w.maker, SRT, await get(`${SRT}/${ret.id}`), 'settle');
    expect(ret).toMatchObject({ status: 'CL', creditNote: { status: 'DR', total: '885' } }); // what QC accepted
    const draft = await get(`/accounts/notes/${ret.creditNote.id}`);
    const put = await w.api(w.maker).put(`/accounts/notes/${draft.id}`, {
      rowVersion: draft.rowVersion, kind: 'CREDIT', docDate: String(draft.docDate).slice(0, 10), sourceId: draft.sourceId, noteReason: 'SALES_RETURN',
      qcRejectedReason: 'Sample: goodwill credit for the damaged valve', lines: [{ sourceLineId: draft.lines[0].sourceLineId, qty: 4 }],
    });
    expect(put.status).toBe(200);
    note = await w.approve('/accounts/notes', put.body);
    expect(note).toMatchObject({ status: 'AU', noteReason: 'SALES_RETURN', basic: '1000', cgstTotal: '90', sgstTotal: '90', total: '1180' });
  });

  it('5 staff claim: the head approves, it is owed to the employee, Accounts pays it with an allocation', async () => {
    claim = await w.approve(CV, await post(CV, { docDate: '2026-09-06', payeePartyId: w.vendor, purpose: 'Sample customer visit', lines: [{ lineDate: '2026-09-03', description: 'Taxi to the customer', ledgerId: travel, amount: 1000 }] }));
    expect(claim).toMatchObject({ status: 'AU', owed: { amount: 1000, paid: 0, state: 'UNPAID' } });
    const item = await w.t.prisma.openItem.findFirstOrThrow({ where: { tenantId: w.co.id, docId: claim.id } });
    payment = await w.approve('/accounts/payments', await post('/accounts/payments', { docDate: '2026-09-10', partyId: w.vendor, ledgerId: bank, amount: 1000, mode: 'NEFT', allocations: [{ openItemId: item.id, amount: 1000 }] }));
    expect(payment.status).toBe('AU');
    expect((await get(`${CV}/${claim.id}`)).owed).toMatchObject({ paid: 1000, state: 'PAID' });
  });

  it('6 stock, ledgers and open items agree', async () => {
    // Stock: 3 pumps sold, 1 given free; 10 valves sold, 4 came back (3 fresh, 1 rejected).
    expect([await stock(w.pump), await stock(w.valve), await stock(w.valve, 'QC_HOLD'), await stock(w.valve, 'REJECTED')]).toEqual([-4, -6, 0, 1]);

    // Books: every voucher balances, so the whole ledger does.
    const all = await w.t.prisma.ledgerEntry.aggregate({ where: { tenantId: w.co.id }, _sum: { debit: true, credit: true } });
    expect(money(all._sum.debit)).toBe(money(all._sum.credit));

    // The customer: the ledger equals what the open items still owe (6490 less the credit note 1180).
    const customerLedger = await ledgerOf({ partyId: w.customer });
    const receivable = (await w.t.prisma.openItem.findMany({ where: { tenantId: w.co.id, partyId: w.customer, side: 'R', status: { not: 'CANCELLED' } } })).reduce((s, i) => s + Number(i.amount) - Number(i.settledAmount), 0);
    expect([await balance(customerLedger), money(receivable)]).toEqual([5310, 5310]);
    expect(await w.t.prisma.openItem.count({ where: { tenantId: w.co.id, docId: freeInvoice.id } })).toBe(0);

    // Sales and output GST: the sale less the return.
    expect([await balance(await ledgerOf({ code: 'SALES' })), await balance(await ledgerOf({ code: 'CGST-OUT' })), await balance(await ledgerOf({ code: 'SGST-OUT' }))]).toEqual([-4500, -405, -405]);

    // The employee: claimed 1000, paid 1000; the expense head and the bank carry it.
    const employeeLedger = await ledgerOf({ partyId: w.vendor });
    const payable = await w.t.prisma.openItem.findMany({ where: { tenantId: w.co.id, partyId: w.vendor, side: 'P' } });
    expect([await balance(employeeLedger), payable.map((i) => [i.status, money(i.settledAmount)])]).toEqual([0, [['SETTLED', 1000]]]);
    expect([await balance(travel), await balance(bank)]).toEqual([1000, -1000]);

    // The replaced machine's successor is in the register with its own warranty.
    const sent = await w.t.prisma.dispatchSerial.findFirstOrThrow({ where: { tenantId: w.co.id, serialNo: 'CO-NEW-1' } });
    expect([sent.status, sent.warrantyStart !== null]).toEqual(['LIVE', true]);
  });

  it('7 maker-checker held on every document, each audited; another company sees none of it', async () => {
    const p = w.t.prisma;
    const docs = [
      ['request', await p.serviceRequest.findUniqueOrThrow({ where: { id: request.id } })], ['free replacement', await p.freeReplacement.findUniqueOrThrow({ where: { id: freeRequest.id } })],
      ['sales return', await p.salesReturn.findUniqueOrThrow({ where: { id: ret.id } })], ['credit note', await p.note.findUniqueOrThrow({ where: { id: note.id } })],
      ['claim', await p.expenseClaim.findUniqueOrThrow({ where: { id: claim.id } })], ['payment', await p.payment.findUniqueOrThrow({ where: { id: payment.id } })],
    ] as const;
    for (const [what, d] of docs) {
      expect([what, !!d.authBy && d.authBy !== d.enteredBy]).toEqual([what, true]);
      expect([what, await p.auditLog.count({ where: { tenantId: w.co.id, entityId: d.id } }) >= 3]).toEqual([what, true]);
    }

    const foreign = await otherCompany(w, 'Phase 5 Other Co');
    for (const path of ['/service/warranty', SRV, FR, SRT, CV, '/accounts/notes', '/accounts/payments']) expect([path, (await w.api(foreign).get(path)).body.total]).toEqual([path, 0]);
    for (const path of [`${SRV}/${request.id}`, `${FR}/${freeRequest.id}`, `${SRT}/${ret.id}`, `${CV}/${claim.id}`]) expect([path, (await w.api(foreign).get(path)).status]).toEqual([path, 404]);
    expect((await w.api(foreign).get(`${SRV}/serial-lookup?serialNo=CO-1`)).body.items).toEqual([]);
    expect((await w.api(foreign).get('/my-work')).body.total).toBe(0);
  });
});
