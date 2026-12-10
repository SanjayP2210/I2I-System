import {
  advanceAmount, BUSINESS_TERM_TYPES, canMoveOrder, childOrderNo, clearanceRefusal, docTotals, ORDER_ACTION_TARGET, ORDER_ACTIONS, ORDER_STATUSES, ORDER_TRANSITIONS,
  ORDER_TYPE_CODES, OrderAction, orderActionRefusal, OrderStatus, splitRemainder, taxPanel,
} from '@erp/shared';
import { orderTerm } from './orders.service';

const STATUSES = Object.keys(ORDER_STATUSES) as OrderStatus[];
const ok = (status: OrderStatus, action: OrderAction, extra: object = {}) => orderActionRefusal({ status, ...extra }, action) === null;

describe('order lists from the legacy form (12 Sales reference)', () => {
  it('has the 14 order types and the 30 business term types', () => {
    expect(ORDER_TYPE_CODES).toHaveLength(14);
    expect(BUSINESS_TERM_TYPES).toHaveLength(30);
    expect(new Set(BUSINESS_TERM_TYPES).size).toBe(30);
  });
  it('maps a quotation term to an order term type; unknown names become General and keep their name', () => {
    expect(orderTerm({ term: 'payment terms', text: '50% advance' })).toEqual({ term: 'Payment Terms', text: '50% advance' });
    expect(orderTerm({ term: 'Installation and commissioning', text: 'Extra' })).toEqual({ term: 'Installation and Commissioning Charges', text: 'Extra' });
    expect(orderTerm({ term: 'Colour', text: 'Blue' })).toEqual({ term: 'General', text: 'Colour: Blue' });
  });
});

describe('order status transitions (06 Allowed order transitions)', () => {
  it('every action that moves an order follows ORDER_TRANSITIONS, from every status', () => {
    for (const action of ORDER_ACTIONS) {
      const to = ORDER_ACTION_TARGET[action];
      if (!to) continue;
      for (const s of STATUSES) {
        // authBy set for release, unset for approve: the only extra condition on those two.
        const allowed = ok(s, action, { authBy: action === 'release' ? 'u1' : null });
        if (allowed) expect(canMoveOrder(s, to)).toBe(true);
        if (!canMoveOrder(s, to)) expect(allowed).toBe(false);
      }
    }
  });
  it('allows exactly B>A, B>H, B>X, A>H, A>PE, A>X, H>A, H>X, PE>E, PE>H, E>F', () => {
    const pairs = STATUSES.flatMap((f) => ORDER_TRANSITIONS[f].map((t) => `${f}>${t}`)).sort();
    expect(pairs).toEqual(['A>H', 'A>PE', 'A>X', 'B>A', 'B>H', 'B>X', 'E>F', 'H>A', 'H>X', 'PE>E', 'PE>H'].sort());
    expect(ORDER_TRANSITIONS.OB).toEqual([]); // imported legacy orders never move
  });
  it('approve: a booked order, or one held before it was authorised; never a draft', () => {
    expect(ok('B', 'approve')).toBe(true);
    expect(ok('B', 'approve', { draft: true })).toBe(false);
    expect(ok('H', 'approve')).toBe(true);
    expect(ok('H', 'approve', { authBy: 'u1' })).toBe(false);
    expect(ok('A', 'approve')).toBe(false);
  });
  it('release: H to A only for an order authorised before the hold', () => {
    expect(ok('H', 'release', { authBy: 'u1' })).toBe(true);
    expect(ok('H', 'release')).toBe(false);
    expect(ok('A', 'release', { authBy: 'u1' })).toBe(false);
  });
  it('hold from B, A, PE; cancel from B, A, H; finish from E only', () => {
    expect(STATUSES.filter((s) => ok(s, 'hold'))).toEqual(['B', 'A', 'PE']);
    expect(STATUSES.filter((s) => ok(s, 'cancel'))).toEqual(['B', 'A', 'H']);
    expect(STATUSES.filter((s) => ok(s, 'finish'))).toEqual(['E']);
  });
  it('edit: a draft, a booked order, or a held one (authorised before the hold or not); never an authorised one', () => {
    expect(ok('B', 'edit', { draft: true })).toBe(true);
    expect(ok('B', 'edit')).toBe(true);
    expect(ok('H', 'edit')).toBe(true);
    expect(ok('H', 'edit', { authBy: 'u1' })).toBe(true); // the edit path of an authorised order: hold, edit, approve again
    expect(ok('A', 'edit', { authBy: 'u1' })).toBe(false);
    for (const s of ['A', 'PE', 'E', 'F', 'X', 'D', 'OB'] as OrderStatus[]) expect(ok(s, 'edit')).toBe(false);
  });
  it('a draft is only edited, booked or cancelled', () => {
    expect(ORDER_ACTIONS.filter((a) => ok('B', a, { draft: true }))).toEqual(['edit', 'book', 'cancel']);
    expect(ok('B', 'book')).toBe(false);
  });
  it('clearance gate: clear an authorised order once; planning only after clearance, once', () => {
    expect(ok('A', 'clear')).toBe(true);
    expect(ok('B', 'clear')).toBe(false);
    expect(ok('A', 'clear', { clearedAt: new Date() })).toBe(false);
    expect(orderActionRefusal({ status: 'A' }, 'plan')).toMatch(/not cleared/);
    expect(ok('A', 'plan', { clearedAt: new Date() })).toBe(true);
    expect(ok('A', 'plan', { clearedAt: new Date(), planningReleasedAt: new Date() })).toBe(false);
    expect(ok('H', 'plan', { clearedAt: new Date() })).toBe(false);
  });
  it('split before clearance only; block stock for an authorised order only', () => {
    expect(ok('B', 'split')).toBe(true);
    expect(ok('A', 'split')).toBe(true);
    expect(ok('A', 'split', { clearedAt: new Date() })).toBe(false);
    expect(ok('H', 'split')).toBe(false);
    expect(STATUSES.filter((s) => ok(s, 'block'))).toEqual(['A']);
  });
});

describe('order totals, advance and tax panel', () => {
  const lines = [
    { qty: 2, listRate: 1000, discPct: 10, gstRate: 18 }, // 1800 taxable, 324 GST
    { qty: 3, listRate: 333.33, gstRate: 5 }, // 999.99 taxable, 50.00 GST
  ];
  it('totals are the sum of the lines; the advance is its percentage of the grand total', () => {
    const t = docTotals(lines, true);
    expect(t).toMatchObject({ subTotal: 2999.99, discountTotal: 200, taxableTotal: 2799.99, taxTotal: 374, grandTotal: 3173.99 });
    expect(advanceAmount(t.grandTotal, 25)).toBe(793.5);
    expect(advanceAmount(t.grandTotal, 0)).toBe(0);
  });
  it('tax panel within the state: CGST and SGST at half each rate, adding up to the tax total', () => {
    const panel = taxPanel(lines, true);
    expect(panel).toEqual([
      { title: 'CGST', rate: 2.5, amount: 25 }, { title: 'CGST', rate: 9, amount: 162 },
      { title: 'SGST', rate: 2.5, amount: 25 }, { title: 'SGST', rate: 9, amount: 162 },
    ]);
    expect(panel.reduce((s, r) => s + r.amount, 0)).toBeCloseTo(docTotals(lines, true).taxTotal, 2);
  });
  it('tax panel across states: IGST at the full rate', () => {
    expect(taxPanel(lines, false)).toEqual([{ title: 'IGST', rate: 5, amount: 50 }, { title: 'IGST', rate: 18, amount: 324 }]);
  });
});

describe('order clearance (gate 1)', () => {
  const base = { grandTotal: 1000, advanceAmount: 300, paymentTermsConfirmed: true, advanceReceived: 300, confirmedAmount: 1000 };
  it('passes when terms are confirmed, the advance is received and the amount is within the total', () => {
    expect(clearanceRefusal(base)).toBeNull();
    expect(clearanceRefusal({ ...base, advanceAmount: 0, advanceReceived: 0, confirmedAmount: 400 })).toBeNull();
  });
  it('refuses unconfirmed terms, a short advance, a zero or excessive amount', () => {
    expect(clearanceRefusal({ ...base, paymentTermsConfirmed: false })?.code).toBe('PAYMENT_TERMS_NOT_CONFIRMED');
    expect(clearanceRefusal({ ...base, advanceReceived: 299.99 })?.code).toBe('ADVANCE_NOT_RECEIVED');
    expect(clearanceRefusal({ ...base, confirmedAmount: 0 })?.code).toBe('CONFIRMED_AMOUNT_REQUIRED');
    expect(clearanceRefusal({ ...base, confirmedAmount: 1000.01 })?.code).toBe('CONFIRMED_ABOVE_TOTAL');
  });
});

describe('split', () => {
  const lines = [{ id: 'a', qty: 10 }, { id: 'b', qty: 2 }];
  it('returns what stays on the parent', () => {
    expect(splitRemainder(lines, [{ lineId: 'a', qty: 4 }, { lineId: 'b', qty: 2 }])).toEqual({ remaining: { a: 6, b: 0 } });
  });
  it('refuses no moves, unknown or repeated lines, too much, or an empty parent', () => {
    expect(splitRemainder(lines, [])).toHaveProperty('error');
    expect(splitRemainder(lines, [{ lineId: 'x', qty: 1 }])).toHaveProperty('error');
    expect(splitRemainder(lines, [{ lineId: 'a', qty: 1 }, { lineId: 'a', qty: 1 }])).toHaveProperty('error');
    expect(splitRemainder(lines, [{ lineId: 'b', qty: 3 }])).toHaveProperty('error');
    expect(splitRemainder(lines, [{ lineId: 'a', qty: 10 }, { lineId: 'b', qty: 2 }])).toEqual({ error: 'The parent order must keep at least one line' });
  });
  it('children keep the parent number with their split number', () => {
    expect(childOrderNo('AC/HO/OP/00012/2627', 2)).toBe('AC/HO/OP/00012/2627-2');
  });
});
