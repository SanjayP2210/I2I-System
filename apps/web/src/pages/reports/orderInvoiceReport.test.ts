import { describe, expect, it } from 'vitest';
import { reportCell } from './OrderInvoiceReport';

describe('a cell of the Order and Invoice Reports', () => {
  it('reads as its column: money in rupees, quantities plain, dates DD-MM-YYYY, blanks as a dash', () => {
    expect(reportCell({ kind: 'money', field: 'value' }, 123456.5)).toBe('₹1,23,456.50');
    expect(reportCell({ kind: 'qty', field: 'qty' }, 1234)).toBe('1,234');
    expect(reportCell({ kind: 'date', field: 'docDate' }, '2026-08-05')).toMatch(/^05-08-2026$/);
    expect(reportCell({ kind: 'text', field: 'party' }, 'Sample Buyer')).toBe('Sample Buyer');
    expect([null, undefined, ''].map((v) => reportCell({ kind: 'text', field: 'x' }, v))).toEqual(['—', '—', '—']);
    expect(reportCell({ kind: 'count', field: 'orders' }, 0)).toBe('0');
  });
});
