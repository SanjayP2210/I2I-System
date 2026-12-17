import { amountInWords, EMPTY_PRINT_PROFILE, hsnTaxTable, isKnownPermission, numberToWords, PRINT_DOCS, printDate, printMoney, printProfileProblems, totalLines, totalsAgree } from '@erp/shared';
import { TemplateContext, TEMPLATES, TotalsMismatch, watermarkOf } from './documents';
import PDFDocument from 'pdfkit';
import { renderPdf } from './pdf';
import { PdfText } from './pdf-text';
import { moneyText } from '../common/list-tools';
import { readLogo } from './print.service';

/** Phase 6b: numbers to words, the tax table and totals, the templates and the PDF itself. Invented sample data. */
describe('Print layouts (6b)', () => {
  describe('amount in words', () => {
    it.each([
      [0, 'Zero'], [7, 'Seven'], [19, 'Nineteen'], [20, 'Twenty'], [45, 'Forty Five'], [100, 'One Hundred'], [101, 'One Hundred One'], [1000, 'One Thousand'], [12_345, 'Twelve Thousand Three Hundred Forty Five'],
      [1_00_000, 'One Lakh'], [99_99_999, 'Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine'], [1_00_00_000, 'One Crore'], [12_34_56_789, 'Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine'],
      [100_00_00_000, 'One Hundred Crore'], [1_00_00_00_00_000, 'Ten Thousand Crore'],
    ])('%d is %s', (n, words) => { expect(numberToWords(n)).toBe(words); });

    it('says rupees and paise, rounds to the paisa, and marks a negative amount', () => {
      expect(amountInWords(11800)).toBe('Rupees Eleven Thousand Eight Hundred Only');
      expect(amountInWords(105000.5)).toBe('Rupees One Lakh Five Thousand and Fifty Paise Only');
      expect(amountInWords(0.07)).toBe('Rupees Zero and Seven Paise Only');
      expect(amountInWords(1.999)).toBe('Rupees Two Only');
      expect(amountInWords(-12)).toBe('Minus Rupees Twelve Only');
      expect(amountInWords(10.05, 'USD', 'Cents')).toBe('USD Ten and Five Cents Only');
      expect(() => numberToWords(-1)).toThrow();
    });
  });

  describe('totals', () => {
    const line = (hsn: string, amount: number, gstRate: number, intra = true) => ({ hsn, amount, gstRate, cgstAmount: intra ? (amount * gstRate) / 200 : 0, sgstAmount: intra ? (amount * gstRate) / 200 : 0, igstAmount: intra ? 0 : (amount * gstRate) / 100 });
    it('the tax table groups by HSN and rate', () => {
      expect(hsnTaxTable([line('8413', 1000, 18), line('7307', 200, 5), line('8413', 500, 18)])).toEqual([
        { hsn: '7307', gstRate: 5, taxable: 200, cgst: 5, sgst: 5, igst: 0, tax: 10 }, { hsn: '8413', gstRate: 18, taxable: 1500, cgst: 135, sgst: 135, igst: 0, tax: 270 },
      ]);
      expect(hsnTaxTable([line('8413', 100, 18, false)])[0]).toMatchObject({ igst: 18, tax: 18 });
    });
    it('the totals box leaves out what is nil and ends with the total; a total that does not add up is found', () => {
      const t = { taxable: 1000, nonTaxable: 0, cgst: 90, sgst: 90, igst: 0, roundOff: 0.4, total: 1180.4 };
      expect(totalLines(t).map(([k]) => k)).toEqual(['Taxable value', 'CGST', 'SGST', 'Round off', 'Grand total']);
      expect(totalsAgree(t)).toBe(true);
      expect(totalsAgree({ ...t, total: 1181 })).toBe(false);
      expect([printMoney(1234567.5), printDate('2026-08-05T00:00:00.000Z'), printMoney(null)]).toEqual(['₹12,34,567.50', '05-08-2026', '']);
      expect([printMoney(-5), printMoney('0'), printMoney(-0.001), printMoney(1200, 'USD')]).toEqual(['-₹5.00', '₹0.00', '₹0.00', 'USD 1,200.00']);
      expect(totalLines({ ...t, roundOff: 0, total: 1180 }, 'Order total', 'USD').map(([, v]) => v)).toEqual(['USD 1,000.00', 'USD 90.00', 'USD 90.00', 'USD 1,180.00']);
    });
  });

  it('print profile: GSTIN, PAN, IFSC, email and lengths are checked; an empty one is fine', () => {
    expect(printProfileProblems(EMPTY_PRINT_PROFILE)).toEqual([]);
    expect(printProfileProblems({ gstin: '24AAACS1234F1Z5', pan: 'AAACS1234F', bankIfsc: 'SAMP0000123', email: 'sales@sample.test' })).toEqual([]);
    expect(printProfileProblems({ gstin: 'X', pan: '1', bankIfsc: 'SAMPLE', email: 'no', footer: 'x'.repeat(201) }).map((p) => p.field).sort()).toEqual(['bankIfsc', 'email', 'footer', 'gstin', 'pan']);
  });

  it('a logo is a PNG or JPEG by its own bytes, of a limited size', () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]);
    expect(readLogo(`data:image/png;base64,${png.toString('base64')}`)).toMatchObject({ logoType: 'image/png' });
    expect(() => readLogo('data:image/svg+xml;base64,AAAA')).toThrow(/PNG or JPEG/);
    expect(() => readLogo(`data:image/png;base64,${Buffer.from('not a picture').toString('base64')}`)).toThrow(/PNG or JPEG/);
    expect(() => readLogo(`data:image/png;base64,${Buffer.concat([png, Buffer.alloc(301 * 1024)]).toString('base64')}`)).toThrow(/too large/);
  });

  it('every printed document has a layout and a real print key', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual(Object.keys(PRINT_DOCS).sort());
    for (const r of Object.values(PRINT_DOCS)) expect(isKnownPermission(`${r}.print`)).toBe(true);
    expect(['DR', 'SB', 'AU', 'CN', 'RJ', 'X'].map(watermarkOf)).toEqual(['DRAFT', 'DRAFT', null, 'CANCELLED', 'REJECTED', 'CANCELLED']);
  });

  describe('the embedded fonts', () => {
    const text = new PdfText(new PDFDocument());

    it('have the rupee sign, Latin, Devanagari and Gujarati, and shape their letters without an empty box', () => {
      for (const s of ['₹12,34,567.50', 'Sample Works – “ok” • é', 'श्री गणेश इंजीनियरिंग वर्क्स, महात्मा गांधी मार्ग, द्वितीय तल', 'શ્રી ક્ષેત્રપાળ એન્જિનિયરિંગ, ઉદ્યોગ નગર ૧૨૩', 'Plot 45, ઉદ્યોગ નગર, कृष्ण मार्ग ₹ 5']) {
        expect(text.clean(s)).toBe(s.normalize('NFC'));
        expect(text.boxes(s)).toEqual([]);
      }
      expect(text.runs('Plot ઉદ્યોગ 45').map((r) => r.font)).toEqual(['base', 'gujarati']);
    });

    it('print a question mark for another script, and never break a figure or lose a word when wrapping', () => {
      expect(text.clean('A 漢 😀\tB\r')).toBe('A ? ? B');
      expect(text.boxes('漢😀')).toEqual([]);
      const s = 'દુકાન નંબર 12, મહાત્મા ગાંધી માર્ગ, અમદાવાદ 380001';
      const lines = text.wrap(s, 90, 9);
      expect(lines.length).toBeGreaterThan(1);
      expect(lines.join(' ')).toBe(s);
      for (const l of lines) expect(text.width(l, 9)).toBeLessThanOrEqual(90.01);
      expect(text.wrap('x'.repeat(60), 50, 9).join('')).toBe('x'.repeat(60));
      const size = text.fit('₹12,34,56,789.00', 40, 8.5);
      expect(size).toBeLessThan(8.5);
      expect(text.wrap('₹12,34,56,789.00', 40.2, size)).toHaveLength(1);
    });

    it('report amounts carry the rupee sign or their own currency; quantities, rates in % and counts do not', () => {
      const c = (field: string, header = 'X', money?: boolean) => ({ field, header, ...(money === undefined ? {} : { money }) });
      expect(moneyText(c('amount'), {}, 1234.5)).toBe('₹1,234.50');
      expect(moneyText(c('balanceLabel'), {}, '1200.00 Dr')).toBe('₹1,200.00 Dr');
      expect(moneyText(c('rate'), { currency: 'USD' }, 10)).toBe('USD 10.00');
      expect(moneyText(c('rate'), { currency: { code: 'EUR' } }, 10)).toBe('EUR 10.00');
      expect([moneyText(c('qty'), {}, 5), moneyText(c('rate', 'Rate %'), {}, 18), moneyText(c('balance', 'Balance', false), {}, 5), moneyText(c('amount'), {}, null)]).toEqual([null, null, null, null]);
      expect(moneyText(c('buckets.D1_30', '1-30 days', true), {}, 5)).toBe('₹5.00');
    });
  });

  describe('every layout, with names and addresses in Hindi and Gujarati', () => {
    const who = 'શ્રી ઉપયોગકર્તા';
    const c: TemplateContext = { profile: { ...EMPTY_PRINT_PROFILE, legalName: 'श्री गणेश वर्क्स', bankName: 'Sample Bank', bankAccountNo: '0001112223', invoiceTerms: 'શરતો લાગુ' }, companyGstin: '24AAACS1234F1Z5', companyState: '', who: () => who };
    const state = { name: 'Gujarat', gstStateCode: '24' };
    const party = { name: 'શ્રી ક્ષેત્રપાળ એન્જિનિયરિંગ', code: 'C1', gstin: '24BBBCS1234F1Z5', phone: '1', state, city: { name: 'अहमदाबाद' } };
    const item = { name: 'पंप', code: 'P1', hsn: { code: '8413' } };
    const doc = { docNo: 'D/1' };
    const line = {
      item, uom: { code: 'NOS' }, hsn: { code: '8413' }, ledger: { name: 'બેંક ખાતું', code: 'BANK' }, qty: '2', listRate: '500', rate: '500', discPct: '0', amount: '1000', value: '1000', gstRate: '18', cgstAmount: '90', sgstAmount: '90', igstAmount: '0', debit: '1180', credit: '0',
      stockQty: '4', poQty: '1', issuedQty: '1', requiredQty: '2', qtyPer: '1', returnedQty: '0', requiredDate: '2026-08-05', description: 'भाग', serials: [{ serialNo: 'SN-1' }], remarks: 'નોંધ', lineDate: '2026-08-05',
    };
    const d = {
      status: 'AU', docNo: 'D/1', docDate: '2026-08-05T00:00:00.000Z', party, vendor: party, shipTo: party, item, uom: { code: 'NOS' }, qty: '2', completedQty: '1', billToAddress: 'दुकान क्रमांक 12, महात्मा गांधी मार्ग', partyAddress: 'પ્લોટ નં. 45, ઉદ્યોગ નગર', vendorAddress: 'દુકાન ૧૨',
      order: { ...doc, deliveryDate: '2026-09-01', party }, prodOrder: doc, jobCard: doc, requisition: doc, receipt: { ...doc, docDate: '2026-08-01', mode: 'CHEQUE', instrumentNo: '000123' }, ledger: { name: 'Sample Bank', code: 'BANK' }, godown: { name: 'मुख्य भंडार', code: 'MAIN' }, machine: { name: 'खराद' }, branch: { name: 'मुख्य' },
      department: 'PRODUCTION', invoiceType: 'GST_TAX', kind: 'CREDIT', noteReason: 'RATE', claimType: 'TA', purpose: 'મુલાકાત', mode: 'CHEQUE', serviceType: 'CHARGEABLE', complaint: 'आवाज़', fault: 'લીકેજ', returnReason: 'Funds insufficient', adjustReason: 'समायोजन', remarks: 'टिप्पणी: ધન્યવાદ', manualReason: 'ખાસ', user: { fullName: who },
      taxableTotal: '1000', nonTaxableTotal: '0', cgstTotal: '90', sgstTotal: '90', igstTotal: '0', taxTotal: '180', roundOff: '0', basic: '1000', grandTotal: '1180', invoiceTotal: '1180', billTotal: '1180', total: '1180', amount: '1180', netAmount: '1180', netPayable: '1180', allocatedAmount: '1000', totalDebit: '1180', totalCredit: '1180',
      totalQty: '2', totalValue: '1000', totalAmount: '1000', materialAmount: '600', processAmount: '400', totalCharges: '1000', perDayCharges: '100', lumpSum: '0', travelCharges: '0', boardingCharges: '0', estimatedCharges: '100', totalAccepted: '2', totalRejected: '0',
      lines: [line], materials: [line], processes: [{ process: 'मशीनिंग', startAt: '2026-08-05T04:30:00.000Z', endAt: '2026-08-05T06:30:00.000Z', hours: '2', costRate: '200', amount: '400' }], jobCards: [{ ...doc, docDate: '2026-08-05', status: 'AU', qty: '2', completedQty: '1' }], progress: [{ entryDate: '2026-08-06', qty: '1', remarks: 'સારું' }],
      allocations: [{ status: 'ACTIVE', amount: '1000', openItem: { docNo: 'INV/1', docDate: '2026-07-01', amount: '1000' } }], visits: [],
    };
    const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
    const text = new PdfText(new PDFDocument());

    it.each(Object.keys(TEMPLATES) as (keyof typeof TEMPLATES)[])('%s: no empty box, no lost letter, and the rupee sign on every amount', async (key) => {
      const printed = TEMPLATES[key](d, c);
      for (const s of strings(printed)) {
        expect([s, text.boxes(s)]).toEqual([s, []]);
        expect(text.clean(s)).toBe(s.normalize('NFC'));
        expect(s).not.toMatch(/^-?[\d,]+\.\d{2}$/); // a bare amount
      }
      expect((await renderPdf({ name: c.profile.legalName, lines: ['અમદાવાદ, अहमदाबाद'] }, printed)).subarray(0, 5).toString()).toBe('%PDF-');
    });

    it('an indent, a requisition, a job card and a production order say what the shop floor needs', () => {
      const all = (k: keyof typeof TEMPLATES) => strings(TEMPLATES[k](d, c)).join('|');
      for (const must of ['Indent', 'Production department', 'P1', '₹1,000.00', 'ખાસ']) expect(all('indents')).toContain(must);
      for (const must of ['Material Requisition', 'मुख्य भंडार', 'Issued so far']) expect(all('requisitions')).toContain(must);
      expect(all('requisitions')).not.toContain('₹');
      for (const must of ['Manufacturing Job Card', 'मशीनिंग', '05-08-2026 10:00', '₹400.00', 'Cost so far']) expect(all('job-cards')).toContain(must);
      for (const must of ['Production Order', 'Still to make', 'સારું', 'Authorised']) expect(all('production-orders')).toContain(must);
    });

    it('a role that does not see cost gets them without money', () => {
      const { totalValue: _v, ...noCost } = { ...d, lines: [{ ...line, rate: undefined, amount: undefined, value: undefined }] };
      expect(strings(TEMPLATES.indents(noCost, c)).join('|')).not.toContain('₹');
      const { totalAmount: _t, materialAmount: _m, ...job } = d;
      expect(TEMPLATES['job-cards'](job, c).totals).toEqual([['Work', '₹400.00']]);
    });
  });

  describe('the invoice', () => {
    const c: TemplateContext = { profile: { ...EMPTY_PRINT_PROFILE, legalName: 'Sample Works', bankName: 'Sample Bank', bankAccountNo: '0001112223' }, companyGstin: '24AAACS1234F1Z5', companyState: '', who: () => 'Sample User' };
    const state = { name: 'Gujarat', gstStateCode: '24' };
    const inv = {
      status: 'AU', invoiceType: 'GST_TAX', docNo: 'INV/2627/0001', docDate: '2026-08-05T00:00:00.000Z', gstin: '24AAACS1234F1Z5', order: { docNo: 'SO-1' }, party: { name: 'Sample Buyer', gstin: '24BBBCS1234F1Z5', state }, shipTo: { name: 'Sample Site', gstin: null, state: { name: 'Goa', gstStateCode: '30' } },
      taxableTotal: '1000', nonTaxableTotal: '0', cgstTotal: '90', sgstTotal: '90', igstTotal: '0', roundOff: '0', invoiceTotal: '1180', irn: 'a'.repeat(64), ackNo: '112010000001', ackDate: '2026-08-05T00:00:00.000Z', signedQr: 'sample.signed.qr', einvoiceStatus: 'GENERATED',
      lines: [{ item: { name: 'Sample pump', code: 'P1' }, hsn: { code: '8413' }, uom: { code: 'NOS' }, qty: '2', listRate: '500', discPct: '0', amount: '1000', gstRate: '18', cgstAmount: '90', sgstAmount: '90', igstAmount: '0', serials: [{ serialNo: 'SN-1' }, { serialNo: 'SN-2' }] }],
    };

    it('carries every mandatory GST field, the IRN and QR, and the amount in words', () => {
      const d = TEMPLATES.invoices(inv, c);
      const text = JSON.stringify(d);
      for (const must of ['Tax Invoice', 'INV/2627/0001', '05-08-2026', '24AAACS1234F1Z5', 'Sample Buyer', '24BBBCS1234F1Z5', 'State: Gujarat (24)', '8413', 'NOS', 'CGST', 'SGST', '₹1,180.00', 'Reverse charge', 'SN-1, SN-2', 'a'.repeat(64), 'sample.signed.qr', 'Sample Site', '0001112223']) expect(text).toContain(must);
      expect(d.meta.find(([k]) => k === 'Place of supply')![1]).toBe('Gujarat (24)'); // the bill-to state, not the site's
      expect(d.words).toBe('Rupees One Thousand One Hundred Eighty Only');
      expect(d.watermark).toBeNull();
    });

    it('does not print a wrong total, nor the IRN of a cancelled e-invoice', () => {
      expect(() => TEMPLATES.invoices({ ...inv, invoiceTotal: '1200' }, c)).toThrow(TotalsMismatch);
      expect(TEMPLATES.invoices({ ...inv, einvoiceStatus: 'CANCELLED' }, c).einvoice).toBeUndefined();
    });

    it('a role that does not see cost gets a purchase order without money', () => {
      const po = { status: 'AU', docNo: 'PO-1', docDate: '2026-08-05', poType: 'GENERAL', vendor: { name: 'Sample Vendor', state }, totalQty: '5', lines: [{ item: { name: 'Gear', code: 'G' }, uom: { code: 'NOS' }, qty: '5' }] };
      const d = TEMPLATES['purchase-orders'](po, c);
      expect(d.tables[0].columns.map((x) => x.header)).toEqual(['#', 'Item', 'Unit', 'Qty']);
      expect(d.words).toBeUndefined();
    });

    it('renders a PDF, over several pages when the lines need them', async () => {
      const pdf = await renderPdf({ name: 'Sample Works', lines: ['1 Sample Road'], footer: 'Sample footer' }, TEMPLATES.invoices(inv, c));
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.subarray(-6).toString()).toContain('%%EOF');
      const long = await renderPdf({ name: 'Sample Works', lines: [] }, { ...TEMPLATES.invoices(inv, c), watermark: 'DRAFT', tables: [{ columns: [{ header: 'A', width: 1 }], rows: Array.from({ length: 200 }, (_, i) => [`Line ${i}`]) }] });
      expect((long.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(2);
    });
  });
});
