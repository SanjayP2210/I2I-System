import { describe, expect, it } from 'vitest';
import { groupHits, paletteEntries, searchStatusLabel, SearchHit } from './search';

const hit = (type: string, typeLabel: string, id: string, number: string, party: string | null = 'Sample Buyer'): SearchHit =>
  ({ type, typeLabel, id, number, party, date: null, status: null, link: `/${type}/${id}` });

describe('global search helpers', () => {
  it('Ctrl+K lists pages, then records, then "See all results" once the query is long enough', () => {
    const entries = paletteEntries([{ path: '/orders', label: 'Orders', group: 'Orders' }], [hit('order', 'Orders', 'o1', 'S/WK/OP/00001/2627')], 'op');
    expect(entries.map((e) => e.kind)).toEqual(['page', 'record', 'all']);
    expect(entries[1]).toMatchObject({ label: 'S/WK/OP/00001/2627 · Sample Buyer', hint: 'Orders', path: '/order/o1' });
    expect(entries[2]).toMatchObject({ path: '/search?q=op' });
    expect(paletteEntries([], [], 'o').map((e) => e.kind)).toEqual([]); // one character: no record search, no "all" row
  });

  it('a master whose name is its only party shows code and name; one without a party shows the number alone', () => {
    expect(paletteEntries([], [hit('item', 'Items', 'i1', 'SMP-PUMP', 'Sample Pump')], 'smp')[0].label).toBe('SMP-PUMP · Sample Pump');
    expect(paletteEntries([], [hit('item', 'Items', 'i1', 'SMP-PUMP', null)], 'smp')[0].label).toBe('SMP-PUMP');
  });

  it('groups hits by type in the order the server sent them', () => {
    const g = groupHits([hit('quotation', 'Quotations', 'q1', 'QT/1'), hit('party', 'Parties', 'p1', 'C1'), hit('quotation', 'Quotations', 'q2', 'QT/2')]);
    expect(g.map((x) => [x.type, x.items.length])).toEqual([['quotation', 2], ['party', 1]]);
  });

  it('shows statuses in words for orders, documents and masters', () => {
    expect(searchStatusLabel('order', 'PE')).toBe('Part Execute');
    expect(searchStatusLabel('order', 'DRAFT')).toBe('Draft');
    expect(searchStatusLabel('invoice', 'AU')).toBe('Authorised');
    expect(searchStatusLabel('party', 'APPROVED')).toBe('Approved');
    expect(searchStatusLabel('item', null)).toBe('');
  });
});
