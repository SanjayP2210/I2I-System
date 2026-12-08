import { canMoveOrder, DOC_STATUSES, LEGACY_ORDER_STATUS, NEW_ORDER_STATUS, ORDER_STATUSES, ORDER_TRANSITIONS, OrderStatus } from '@erp/shared';

/** Order statuses and transitions exactly as 06_FLOWS lists them. */
describe('order statuses', () => {
  const all = Object.keys(ORDER_STATUSES) as OrderStatus[];

  it('has the nine order codes, each with a label', () => {
    expect(all).toEqual(['B', 'A', 'H', 'PE', 'E', 'F', 'X', 'D', 'OB']);
    expect(ORDER_STATUSES.OB).toBe('Old Booked');
  });

  it('allows exactly the transitions in 06_FLOWS and refuses every other pair', () => {
    const allowed = ['B>A', 'B>H', 'B>X', 'A>H', 'A>PE', 'A>X', 'H>A', 'H>X', 'PE>E', 'PE>H', 'E>F'];
    const found = all.flatMap((from) => all.filter((to) => canMoveOrder(from, to)).map((to) => `${from}>${to}`));
    expect(found.sort()).toEqual([...allowed].sort());
  });

  it('starts new orders Booked; OB is only for imported legacy orders and is never reached or left', () => {
    expect(NEW_ORDER_STATUS).toBe('B');
    expect(LEGACY_ORDER_STATUS).toBe('OB');
    expect(all.filter((from) => canMoveOrder(from, 'OB'))).toEqual([]);
    expect(ORDER_TRANSITIONS.OB).toEqual([]);
  });

  it('Finish, Cancelled and Deactivated are final', () => {
    for (const s of ['F', 'X', 'D'] as OrderStatus[]) expect(ORDER_TRANSITIONS[s]).toEqual([]);
  });
});

describe('document statuses', () => {
  it('has the common set for other documents', () => {
    expect(Object.keys(DOC_STATUSES)).toEqual(['DR', 'SB', 'CK', 'AU', 'RJ', 'CL', 'CN']);
  });
});
