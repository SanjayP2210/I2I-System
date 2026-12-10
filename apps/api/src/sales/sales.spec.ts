import { ageInDays, docTotals, lineTotals, round, salesActionRefusal, SALES_DOC_STATUSES, withRevision } from '@erp/shared';

describe('sales document totals', () => {
  it('rounds half away from zero exactly as written', () => {
    expect(round(1.005, 2)).toBe(1.01);
    expect(round(2.675, 2)).toBe(2.68);
    expect(round(-2.345, 2)).toBe(-2.35);
    expect(round(10.00005, 4)).toBe(10.0001);
  });

  it('a line: rate is list less discount, amount is qty x rate, CGST and SGST half each within the state', () => {
    expect(lineTotals({ qty: 3, listRate: 1000, discPct: 10, gstRate: 18 }, true)).toEqual({ rate: 900, amount: 2700, cgstAmount: 243, sgstAmount: 243, igstAmount: 0, margin: null });
  });

  it('IGST across states; the odd paisa of an intra-state split goes to SGST', () => {
    expect(lineTotals({ qty: 1, listRate: 100.05, gstRate: 5 }, false)).toMatchObject({ amount: 100.05, cgstAmount: 0, sgstAmount: 0, igstAmount: 5 });
    const split = lineTotals({ qty: 1, listRate: 100.1, gstRate: 5 }, true); // GST 5.01
    expect([split.cgstAmount, split.sgstAmount]).toEqual([2.5, 2.51]);
  });

  it('margin is (rate - cost) x qty when a cost price is known', () => {
    expect(lineTotals({ qty: 4, listRate: 250, discPct: 20, gstRate: 18, costPrice: 150 }, true).margin).toBe(200);
  });

  it('document totals are the sum of the lines, with discount and grand total', () => {
    const t = docTotals([{ qty: 3, listRate: 1000, discPct: 10, gstRate: 18 }, { qty: 2, listRate: 49.99, gstRate: 5 }], true);
    expect(t).toEqual({ subTotal: 3099.98, discountTotal: 300, taxableTotal: 2799.98, cgstTotal: 245.5, sgstTotal: 245.5, igstTotal: 0, taxTotal: 491, grandTotal: 3290.98 });
    expect(docTotals([], false).grandTotal).toBe(0);
  });

  it('a zero-rated line adds no tax', () => {
    expect(docTotals([{ qty: 1, listRate: 500, gstRate: 0 }], false)).toMatchObject({ taxTotal: 0, grandTotal: 500 });
  });
});

describe('sales document status rules', () => {
  const q = (status: (typeof SALES_DOC_STATUSES)[number], acceptedAt: string | null = null) => ({ kind: 'quotation' as const, status, acceptedAt });
  it('edits and submits only drafts and rejected documents', () => {
    expect(salesActionRefusal(q('DR'), 'edit')).toBeNull();
    expect(salesActionRefusal(q('RJ'), 'submit')).toBeNull();
    for (const s of ['SB', 'AU', 'CL', 'CN'] as const) expect(salesActionRefusal(q(s), 'edit')).toMatch(/only a draft/);
  });
  it('approves and rejects only submitted ones', () => {
    expect(salesActionRefusal(q('SB'), 'approve')).toBeNull();
    expect(salesActionRefusal(q('DR'), 'approve')).toMatch(/only a submitted/);
    expect(salesActionRefusal(q('AU'), 'reject')).toMatch(/only a submitted/);
  });
  it('cancels any open document, never a closed, cancelled or accepted one', () => {
    for (const s of ['DR', 'SB', 'AU', 'RJ'] as const) expect(salesActionRefusal(q(s), 'cancel')).toBeNull();
    expect(salesActionRefusal(q('CN'), 'cancel')).toMatch(/already closed or cancelled/);
    expect(salesActionRefusal(q('AU', '2026-12-01'), 'cancel')).toMatch(/accepted/);
  });
  it('accepts an authorised quotation once; a proforma is never accepted', () => {
    expect(salesActionRefusal(q('AU'), 'accept')).toBeNull();
    expect(salesActionRefusal(q('SB'), 'accept')).toMatch(/only an authorised/);
    expect(salesActionRefusal(q('AU', '2026-12-01'), 'accept')).toMatch(/already accepted/);
    expect(salesActionRefusal({ kind: 'proforma', status: 'AU' }, 'accept')).toMatch(/Only a quotation/);
  });
  it('revises an authorised or rejected quotation that is not accepted', () => {
    expect(salesActionRefusal(q('AU'), 'revise')).toBeNull();
    expect(salesActionRefusal(q('RJ'), 'revise')).toBeNull();
    expect(salesActionRefusal(q('DR'), 'revise')).toMatch(/only an authorised or rejected/);
    expect(salesActionRefusal(q('AU', '2026-12-01'), 'revise')).toMatch(/accepted/);
    expect(salesActionRefusal({ kind: 'proforma', status: 'AU' }, 'revise')).toMatch(/Only a quotation/);
  });
  it('closes only authorised documents', () => {
    expect(salesActionRefusal(q('AU'), 'close')).toBeNull();
    expect(salesActionRefusal(q('SB'), 'close')).toMatch(/only an authorised/);
  });
  it('shows the revision after the number, and counts whole days waiting', () => {
    expect(withRevision('T/QT/00001/2627', 0)).toBe('T/QT/00001/2627');
    expect(withRevision('T/QT/00001/2627', 2)).toBe('T/QT/00001/2627 R2');
    expect(ageInDays('2026-12-01T10:00:00Z', new Date('2026-12-04T09:00:00Z'))).toBe(2);
  });
});
