import { docTotals, invoiceTotals, lineTax, lineTaxTotals, lineTotals, taxPanel, TAX_CATEGORY_CODES } from '@erp/shared';

/** 01_DECISIONS #41: one line-tax rule for quotations, proformas, orders and invoices. Sample figures only. */
describe('lineTax (shared line tax of every sales document)', () => {
  const line = { qty: 3, listRate: 333.33, discPct: 5, gstRate: 18 };

  it('a Taxable line (or one with no category) is taxed at its slab rate, exactly as lineTotals', () => {
    for (const taxCategory of ['TAXABLE', undefined, null]) {
      const t = lineTax({ ...line, taxCategory }, true);
      expect(t).toMatchObject({ ...lineTotals(line, true), taxCategory: 'TAXABLE', gstRate: 18 });
    }
    expect(lineTax(line, true)).toMatchObject({ amount: 949.99, cgstAmount: 85.5, sgstAmount: 85.5, igstAmount: 0 });
    expect(lineTax(line, false)).toMatchObject({ cgstAmount: 0, sgstAmount: 0, igstAmount: 171 });
  });

  it('nil rated, exempt, non-GST and zero-rated lines carry 0% GST whatever the slab, and keep their value', () => {
    for (const taxCategory of TAX_CATEGORY_CODES.filter((c) => c !== 'TAXABLE')) {
      for (const intra of [true, false]) {
        expect(lineTax({ ...line, taxCategory }, intra)).toMatchObject({ taxCategory, gstRate: 0, amount: 949.99, cgstAmount: 0, sgstAmount: 0, igstAmount: 0 });
      }
    }
  });

  it('an unknown category is treated as Taxable, never as tax-free', () => {
    expect(lineTax({ ...line, taxCategory: 'BOGUS' }, true)).toMatchObject({ taxCategory: 'TAXABLE', gstRate: 18 });
  });

  it('keeps the margin from the cost price', () => {
    expect(lineTax({ ...line, costPrice: 300, taxCategory: 'EXEMPT' }, true).margin).toBe(49.99);
  });

  describe('lineTaxTotals', () => {
    const mixed = [
      { qty: 3, listRate: 333.33, discPct: 5, gstRate: 18 },
      { qty: 2, listRate: 125.5, gstRate: 18, taxCategory: 'NON_GST' },
      { qty: 1, listRate: 999.99, discPct: 2.5, gstRate: 28, taxCategory: 'ZERO_RATED' },
      { qty: 4, listRate: 10.01, gstRate: 5, taxCategory: 'EXEMPT' },
      { qty: 1, listRate: 250, gstRate: 18, taxCategory: 'TAXABLE' },
    ];

    it('keeps non-taxable value apart from the taxable value; the grand total includes both', () => {
      const t = lineTaxTotals(mixed, true);
      expect(t).toEqual({
        subTotal: 2541.02, discountTotal: 75, taxableTotal: 1199.99, nonTaxableTotal: 1266.03,
        cgstTotal: 108, sgstTotal: 108, igstTotal: 0, taxTotal: 216, grandTotal: 2682.02,
      });
      expect(lineTaxTotals(mixed, false)).toMatchObject({ cgstTotal: 0, sgstTotal: 0, igstTotal: 216, grandTotal: 2682.02 });
    });

    it('with every line Taxable it equals docTotals, with nothing apart', () => {
      const taxable = mixed.map(({ taxCategory: _c, ...l }) => l);
      expect(lineTaxTotals(taxable, true)).toEqual({ ...docTotals(taxable, true), nonTaxableTotal: 0 });
    });

    it('gives the same totals as the invoice (before its round-off) for the same lines', () => {
      for (const intra of [true, false]) {
        const { roundOff: _r, invoiceTotal: _i, ...inv } = invoiceTotals(mixed, intra, true);
        expect(inv).toEqual(lineTaxTotals(mixed, intra));
      }
    });

    it('gives the same totals from stored lines (rate already 0) as from the slab rate', () => {
      const stored = mixed.map((l) => ({ ...l, gstRate: lineTax(l, true).gstRate }));
      expect(lineTaxTotals(stored, true)).toEqual(lineTaxTotals(mixed, true));
    });

    it('the tax panel shows no row for a non-taxable line', () => {
      expect(taxPanel(mixed, true)).toEqual([{ title: 'CGST', rate: 9, amount: 108 }, { title: 'SGST', rate: 9, amount: 108 }]);
      expect(taxPanel(mixed, false)).toEqual([{ title: 'IGST', rate: 18, amount: 216 }]);
    });
  });
});
