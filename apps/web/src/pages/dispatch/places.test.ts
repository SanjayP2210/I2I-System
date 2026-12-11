import { describe, expect, it } from 'vitest';
import { effectiveGodown, placeBody, placeOf, Places, usableAt } from './places';

const places: Places = {
  mainGodownId: 'g2',
  godowns: [{ id: 'g1', code: 'A', name: 'Main', locations: [] }, { id: 'g2', code: 'B', name: 'Side', locations: [{ id: 'l1', code: 'S1', name: 'Rack' }] }],
  stock: [
    { itemId: 'i1', godownId: 'g1', locationId: null, qty: 5 },
    { itemId: 'i1', godownId: 'g2', locationId: 'l1', qty: 3 },
    { itemId: 'i1', godownId: 'g2', locationId: null, qty: 1.5 },
    { itemId: 'i2', godownId: 'g1', locationId: null, qty: 9 },
  ],
};

describe('dispatch godown pick', () => {
  it('usable stock of an item in a godown, or one location of it', () => {
    expect(usableAt(places, 'i1', 'g2')).toBe(4.5);
    expect(usableAt(places, 'i1', 'g2', 'l1')).toBe(3);
    expect(usableAt(places, 'i1', 'g2', '')).toBe(1.5); // the godown floor, no location
    expect(usableAt(places, 'i1', '')).toBe(0);
    expect(usableAt(undefined, 'i1', 'g1')).toBe(0);
  });

  it('a blank godown is the main godown', () => {
    expect(effectiveGodown(places, { godownId: '', locationId: '' })).toBe('g2');
    expect(effectiveGodown(places, { godownId: 'g1', locationId: '' })).toBe('g1');
  });

  it('the API body leaves a blank godown out, so the server takes the main godown', () => {
    expect(placeBody({ godownId: '', locationId: '' })).toEqual({});
    expect(placeBody({ godownId: 'g2', locationId: '' })).toEqual({ godownId: 'g2', locationId: null });
    expect(placeBody({ godownId: 'g2', locationId: 'l1' })).toEqual({ godownId: 'g2', locationId: 'l1' });
    expect(placeOf({ godownId: null, locationId: null })).toEqual({ godownId: '', locationId: '' });
  });
});
