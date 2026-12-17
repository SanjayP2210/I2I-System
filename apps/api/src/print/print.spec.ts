import { amountInWords, EMPTY_PRINT_PROFILE, hsnTaxTable, isKnownPermission, numberToWords, PRINT_DOCS, printDate, printMoney, printProfileProblems, totalLines, totalsAgree } from '@erp/shared';
import { TemplateContext, TEMPLATES, TotalsMismatch, watermarkOf } from './documents';
import { pdfText, renderPdf } from './pdf';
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
      expect([printMoney(1234567.5), printDate('2026-08-05T00:00:00.000Z'), printMoney(null)]).toEqual(['12,34,567.50', '05-08-2026', '']);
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
      for (const must of ['Tax Invoice', 'INV/2627/0001', '05-08-2026', '24AAACS1234F1Z5', 'Sample Buyer', '24BBBCS1234F1Z5', 'State: Gujarat (24)', '8413', 'NOS', 'CGST', 'SGST', '1,180.00', 'Reverse charge', 'SN-1, SN-2', 'a'.repeat(64), 'sample.signed.qr', 'Sample Site', '0001112223']) expect(text).toContain(must);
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

    it('renders a PDF, over several pages when the lines need them; text outside the font is replaced', async () => {
      const pdf = await renderPdf({ name: 'Sample Works', lines: ['1 Sample Road'], footer: 'Sample footer' }, TEMPLATES.invoices(inv, c));
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.subarray(-6).toString()).toContain('%%EOF');
      const long = await renderPdf({ name: 'Sample Works', lines: [] }, { ...TEMPLATES.invoices(inv, c), watermark: 'DRAFT', tables: [{ columns: [{ header: 'A', width: 1 }], rows: Array.from({ length: 200 }, (_, i) => [`Line ${i}`]) }] });
      expect((long.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(2);
      expect(pdfText('₹ 5 – “ok” नमस्ते')).toBe('Rs 5 - "ok" ??????');
    });
  });
});
