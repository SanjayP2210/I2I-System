import { describe, expect, it } from 'vitest';
import { applyFilterParams, fileNameOf, filterParamsOf, sameFilters } from './listParams';

describe('list filter parameters', () => {
  it('reads q and the list\'s own filters, skipping blanks and other parameters', () => {
    const p = new URLSearchParams('q=steel&type=VENDOR&isActive=&page=3&foo=1');
    expect(filterParamsOf(p, ['type', 'isActive'])).toEqual({ q: 'steel', type: 'VENDOR' });
  });
  it('applying a saved filter replaces the filters, resets the page and ignores unknown keys', () => {
    const p = applyFilterParams(new URLSearchParams('q=old&type=CUSTOMER&page=4&tab=x'), ['type', 'isActive'], { isActive: 'true', evil: '1' });
    expect(Object.fromEntries(p)).toEqual({ tab: 'x', isActive: 'true' });
  });
  it('compares filters regardless of order and blanks', () => {
    expect(sameFilters({ a: '1', b: '2' }, { b: '2', a: '1', c: '' })).toBe(true);
    expect(sameFilters({ a: '1' }, { a: '2' })).toBe(false);
  });
  it('takes the download name from Content-Disposition', () => {
    expect(fileNameOf('attachment; filename="parties-2026-12-10.xlsx"', 'x.xlsx')).toBe('parties-2026-12-10.xlsx');
    expect(fileNameOf(null, 'x.xlsx')).toBe('x.xlsx');
  });
});
