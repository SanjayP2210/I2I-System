import {
  ALL_PERMISSIONS, canMoveOrder, DEFAULT_SERIES, DEFAULT_SETTINGS, defaultRolePermissions, GST_INVOICE_NO_MAX, INVOICE_ACTIONS, INVOICE_STATUSES, INVOICE_TYPES, InvoiceClearanceInput,
  invoiceActionRefusal, invoiceablePending, invoiceCancelRefusal, invoiceClearanceRefusal, invoiceQtyRefusal, invoiceTotals, invoiceTypeRefusal, longestDocNo,
  orderStatusAfterInvoice, OrderStatus, effectiveTaxCategory, categoryGstRate, TAX_CATEGORY_CODES, proformaFromOrderRefusal,
} from '@erp/shared';

describe('invoice totals and rounding', () => {
  it('splits GST into CGST and SGST within the state, SGST taking the odd paisa', () => {
    // 3 x 333.33 = 999.99 taxable, 18% = 179.9982 -> 180.00; halves 90.00 and 90.00
    const t = invoiceTotals([{ qty: 3, listRate: 333.33, gstRate: 18 }], true, false);
    expect(t.taxableTotal).toBe(999.99);
    expect(t.cgstTotal + t.sgstTotal).toBeCloseTo(180, 2);
    expect(t.igstTotal).toBe(0);
    expect(t.sgstTotal).toBeGreaterThanOrEqual(t.cgstTotal);
    expect(t.roundOff).toBe(0);
    expect(t.invoiceTotal).toBe(t.grandTotal);
  });

  it('charges IGST at the full rate across states', () => {
    const t = invoiceTotals([{ qty: 2, listRate: 1000, discPct: 10, gstRate: 12 }], false, true);
    expect(t.subTotal).toBe(2000);
    expect(t.discountTotal).toBe(200);
    expect(t.taxableTotal).toBe(1800);
    expect(t.igstTotal).toBe(216);
    expect(t.cgstTotal + t.sgstTotal).toBe(0);
    expect(t.grandTotal).toBe(2016);
  });

  it('adds up mixed GST rates line by line', () => {
    const t = invoiceTotals([{ qty: 1, listRate: 100, gstRate: 5 }, { qty: 1, listRate: 100, gstRate: 28 }], true, false);
    expect(t.taxTotal).toBe(33);
    expect(t.grandTotal).toBe(233);
  });

  it('rounds the invoice total to the rupee when the company rounds, half a rupee up', () => {
    const down = invoiceTotals([{ qty: 1, listRate: 100.4, gstRate: 0 }], true, true);
    expect(down.roundOff).toBe(-0.4);
    expect(down.invoiceTotal).toBe(100);
    const up = invoiceTotals([{ qty: 1, listRate: 100.5, gstRate: 0 }], true, true);
    expect(up.roundOff).toBe(0.5);
    expect(up.invoiceTotal).toBe(101);
    const off = invoiceTotals([{ qty: 1, listRate: 100.4, gstRate: 0 }], true, false);
    expect(off.roundOff).toBe(0);
    expect(off.invoiceTotal).toBe(100.4);
  });

  it('keeps the round-off within half a rupee for many totals', () => {
    for (let paise = 0; paise < 100; paise += 7) {
      const t = invoiceTotals([{ qty: 1, listRate: 1234 + paise / 100, gstRate: 18 }], true, true);
      expect(Math.abs(t.roundOff)).toBeLessThanOrEqual(0.5);
      expect(Number.isInteger(t.invoiceTotal)).toBe(true);
      expect(t.invoiceTotal).toBeCloseTo(t.grandTotal + t.roundOff, 2);
    }
  });

  it('rounds by default (company setting invoiceRoundOff)', () => {
    expect(DEFAULT_SETTINGS.invoiceRoundOff).toBe(true);
  });
});

describe('Invoice Clearance (gate 2) hard stop', () => {
  const base: InvoiceClearanceInput = { orderStatus: 'A', orderType: 'PR_STD', orderCleared: true, creditDays: 0, paymentStatus: 'PENDING' };

  it('stops an advance client until the payment is received', () => {
    expect(invoiceClearanceRefusal(base)?.code).toBe('PAYMENT_NOT_RECEIVED');
    expect(invoiceClearanceRefusal({ ...base, paymentStatus: 'CREDIT_OK' })?.code).toBe('PAYMENT_NOT_RECEIVED');
    expect(invoiceClearanceRefusal({ ...base, paymentStatus: 'RECEIVED' })).toBeNull();
  });

  it('stops a credit client until the credit terms are met', () => {
    const credit = { ...base, creditDays: 30 };
    expect(invoiceClearanceRefusal(credit)?.code).toBe('CREDIT_TERMS_NOT_MET');
    expect(invoiceClearanceRefusal({ ...credit, paymentStatus: 'CREDIT_OK' })).toBeNull();
    expect(invoiceClearanceRefusal({ ...credit, paymentStatus: 'RECEIVED' })).toBeNull();
  });

  it('has no payment step for a free-replacement order', () => {
    expect(invoiceClearanceRefusal({ ...base, orderType: 'PR_FR' })).toBeNull();
  });

  it('lets an override pass the payment stop only', () => {
    expect(invoiceClearanceRefusal(base, { override: true })).toBeNull();
    expect(invoiceClearanceRefusal({ ...base, orderCleared: false }, { override: true })?.code).toBe('ORDER_NOT_CLEARED');
    for (const s of ['B', 'H', 'X', 'E', 'F'] as const) expect(invoiceClearanceRefusal({ ...base, orderStatus: s }, { override: true })?.code).toBe('ORDER_NOT_LIVE');
    expect(invoiceClearanceRefusal({ ...base, orderStatus: 'PE', paymentStatus: 'RECEIVED' })).toBeNull();
  });
});

describe('invoice types', () => {
  it('uses the goods, service and free-replacement series, within 16 characters by default', () => {
    expect(INVOICE_TYPES.GST_TAX.series).toBe('INV');
    expect(INVOICE_TYPES.GST_OGS.series).toBe('INV');
    expect(INVOICE_TYPES.GST_SERVICE.series).toBe('SINV');
    expect(INVOICE_TYPES.FREE_REPLACEMENT.series).toBe('FOC');
    for (const t of Object.values(INVOICE_TYPES)) {
      expect(DEFAULT_SERIES[t.series]).not.toContain('{B}');
      expect(longestDocNo(DEFAULT_SERIES[t.series], 'ANYCODE').length).toBeLessThanOrEqual(GST_INVOICE_NO_MAX);
    }
  });

  it('fits the type to the place of supply and the order type', () => {
    expect(invoiceTypeRefusal('GST_TAX', { orderType: 'PR_STD', intraState: true })).toBeNull();
    expect(invoiceTypeRefusal('GST_TAX', { orderType: 'PR_STD', intraState: false })).toMatch(/OGS/);
    expect(invoiceTypeRefusal('GST_OGS', { orderType: 'PR_STD', intraState: false })).toBeNull();
    expect(invoiceTypeRefusal('GST_OGS', { orderType: 'PR_STD', intraState: true })).toMatch(/Tax Invoice/);
    expect(invoiceTypeRefusal('GST_SERVICE', { orderType: 'BUS_SUP', intraState: false })).toBeNull();
    expect(invoiceTypeRefusal('FREE_REPLACEMENT', { orderType: 'PR_STD', intraState: true })).toMatch(/free-replacement order/);
    expect(invoiceTypeRefusal('GST_TAX', { orderType: 'PR_FR', intraState: true })).toMatch(/Free Replacement Invoice/);
    expect(invoiceTypeRefusal('FREE_REPLACEMENT', { orderType: 'PR_WEB_FR', intraState: false })).toBeNull();
  });
});

describe('invoice statuses', () => {
  const allowed: Record<string, string[]> = { edit: ['DR', 'RJ'], submit: ['DR', 'RJ'], approve: ['SB'], reject: ['SB'], cancel: ['DR', 'SB', 'AU', 'RJ'] };
  it.each(INVOICE_ACTIONS.flatMap((a) => INVOICE_STATUSES.map((s) => [a, s] as const)))('%s on %s', (action, status) => {
    expect(invoiceActionRefusal(status, action) === null).toBe(allowed[action].includes(status));
  });

  it('cancels an issued invoice only while the order is not executed', () => {
    expect(invoiceCancelRefusal('AU', 'PE')).toBeNull();
    expect(invoiceCancelRefusal('AU', 'A')).toBeNull();
    expect(invoiceCancelRefusal('AU', 'E')).toMatch(/credit note/);
    expect(invoiceCancelRefusal('DR', 'E')).toBeNull();
  });
});

describe('quantities and order status after an invoice', () => {
  it('invoices only what is left on the order line', () => {
    expect(invoiceablePending(5, 2)).toBe(3);
    expect(invoiceablePending(5, 6)).toBe(0);
    expect(invoiceQtyRefusal(3, 3)).toBeNull();
    expect(invoiceQtyRefusal(3.5, 3)).toMatch(/Only 3/);
    expect(invoiceQtyRefusal(0, 3)).toMatch(/positive/);
  });

  it('moves the order A to PE, then PE to E when fully invoiced, along allowed transitions only', () => {
    expect(orderStatusAfterInvoice('A', false)).toEqual(['PE']);
    expect(orderStatusAfterInvoice('A', true)).toEqual(['PE', 'E']);
    expect(orderStatusAfterInvoice('PE', false)).toEqual([]);
    expect(orderStatusAfterInvoice('PE', true)).toEqual(['E']);
    for (const s of ['B', 'H', 'E', 'F', 'X'] as const) expect(orderStatusAfterInvoice(s, true)).toEqual([]);
    for (const from of ['A', 'PE'] as const) {
      let s: OrderStatus = from;
      for (const to of orderStatusAfterInvoice(from, true)) { expect(canMoveOrder(s, to)).toBe(true); s = to; }
    }
  });
});

describe('permission keys of slice 2d-1', () => {
  it('has the payment status keys in the catalog, started on the Accounts role', () => {
    expect(ALL_PERMISSIONS).toEqual(expect.arrayContaining(['ord.payment_status.view', 'ord.payment_status.edit', 'ord.invoice_clearance.override', 'dis.invoice.approve']));
    expect(defaultRolePermissions('accounts')).toEqual(expect.arrayContaining(['ord.payment_status.view', 'ord.payment_status.edit']));
    // Nobody but Admin starts with override (05).
    expect(defaultRolePermissions('order_control')).not.toContain('ord.invoice_clearance.override');
  });
});

describe('slice 2d-1 addendum (01 #38 to #41)', () => {
  it('#41 tax category: the item override wins over the HSN code; unknown values fall back to Taxable', () => {
    expect(effectiveTaxCategory('EXEMPT', null)).toBe('EXEMPT');
    expect(effectiveTaxCategory('TAXABLE', 'NIL_RATED')).toBe('NIL_RATED');
    expect(effectiveTaxCategory('EXEMPT', 'TAXABLE')).toBe('TAXABLE');
    expect(effectiveTaxCategory(undefined, undefined)).toBe('TAXABLE');
    expect(effectiveTaxCategory('BOGUS', 'ALSO_BOGUS')).toBe('TAXABLE');
    expect(TAX_CATEGORY_CODES).toEqual(['TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED']);
    for (const c of TAX_CATEGORY_CODES) expect(categoryGstRate(c, 18)).toBe(c === 'TAXABLE' ? 18 : 0);
  });

  it('#41 invoice totals: non-taxable lines carry 0% GST and are totalled apart from the taxable value', () => {
    const t = invoiceTotals([
      { qty: 1, listRate: 1000, gstRate: 18 },
      { qty: 1, listRate: 500, gstRate: 18, taxCategory: 'EXEMPT' },
      { qty: 2, listRate: 100, gstRate: 5, taxCategory: 'ZERO_RATED' },
    ], false, true);
    expect(t).toMatchObject({ taxableTotal: 1000, nonTaxableTotal: 700, igstTotal: 180, taxTotal: 180, grandTotal: 1880, invoiceTotal: 1880, discountTotal: 0 });
    expect(invoiceTotals([{ qty: 1, listRate: 100, gstRate: 18 }], true, false).nonTaxableTotal).toBe(0);
  });

  it('#39 proforma from an order: only for an advance-payment customer and a live order', () => {
    expect(proformaFromOrderRefusal({ status: 'A', creditDays: 0, advancePct: 0 })).toBeNull();
    expect(proformaFromOrderRefusal({ status: 'B', creditDays: 45, advancePct: 30 })).toBeNull();
    expect(proformaFromOrderRefusal({ status: 'A', creditDays: 30, advancePct: 0 })?.code).toBe('NOT_ADVANCE_CUSTOMER');
    for (const s of ['H', 'E', 'F', 'X']) expect(proformaFromOrderRefusal({ status: s, creditDays: 0, advancePct: 0 })?.code).toBe('ORDER_NOT_LIVE');
  });

  it('#40 payment-received marker: RECEIVED passes the stop for an advance client, PENDING does not', () => {
    const base: InvoiceClearanceInput = { orderStatus: 'A', orderType: 'PR_STD', orderCleared: true, creditDays: 0, paymentStatus: 'PENDING' };
    expect(invoiceClearanceRefusal(base)?.code).toBe('PAYMENT_NOT_RECEIVED');
    expect(invoiceClearanceRefusal({ ...base, paymentStatus: 'RECEIVED' })).toBeNull();
    expect(invoiceClearanceRefusal({ ...base, paymentStatus: 'CREDIT_OK' })?.code).toBe('PAYMENT_NOT_RECEIVED');
  });

  it('#38 Support books and edits orders, Sales views them; nobody but Admin starts with order approval', () => {
    expect(defaultRolePermissions('order_control')).toEqual(expect.arrayContaining(['ord.order.create', 'ord.order.edit']));
    expect(defaultRolePermissions('sales').filter((k) => k.startsWith('ord.order.'))).toEqual(['ord.order.view']);
    for (const r of ['sales', 'order_control'] as const) expect(defaultRolePermissions(r)).not.toContain('ord.order.approve');
  });
});
