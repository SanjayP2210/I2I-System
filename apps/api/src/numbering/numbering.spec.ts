import {
  DEFAULT_SERIES, formatDocNo, GST_INVOICE_NO_MAX, INVOICE_SERIES, invalidSeriesPattern, isInvoiceSeries, longestDocNo, seriesPattern,
} from '@erp/shared';

describe('formatDocNo', () => {
  it('builds a quotation number like RE/QT/00012/2627', () => {
    expect(formatDocNo(DEFAULT_SERIES.QT, { tenant: 'RE', fy: '2627', no: 12 })).toBe('RE/QT/00012/2627');
  });
  it('builds a GRN number with the FY before the serial', () => {
    expect(formatDocNo(DEFAULT_SERIES.GR, { tenant: 'RE', fy: '2627', no: 7 })).toBe('RE/GR/2627/00007');
  });
  it('does not truncate numbers longer than the pad width', () => {
    expect(formatDocNo(DEFAULT_SERIES.VR, { tenant: 'RE', fy: '2627', no: 123456 })).toBe('RE/VR/123456/2627');
  });
});

describe('order, PO and repair job card series (06_FLOWS)', () => {
  it('numbers new orders OP; OB is a legacy status, never a series', () => {
    expect(formatDocNo(DEFAULT_SERIES.OP, { tenant: 'RE', fy: '2627', no: 12 })).toBe('RE/OP/00012/2627');
    expect(DEFAULT_SERIES.OB).toBeUndefined();
    expect(Object.values(DEFAULT_SERIES).some((p) => p.includes('/OB/'))).toBe(false);
  });
  it('numbers purchase orders {T}/G/POI/{FY}/nnnn', () => {
    expect(formatDocNo(DEFAULT_SERIES.POI, { tenant: 'RE', fy: '2627', no: 7 })).toBe('RE/G/POI/2627/0007');
  });
  it('numbers repair job cards {T}/RJC/nnnnn/{FY}', () => {
    expect(formatDocNo(DEFAULT_SERIES.RJC, { tenant: 'RE', fy: '2627', no: 3 })).toBe('RE/RJC/00003/2627');
  });
});

describe('company patterns for invoices and gate passes (01_DECISIONS #31)', () => {
  it('uses neutral defaults: no company code, and invoice numbers within 16 characters', () => {
    for (const t of ['INV', 'SINV', 'FOC', 'RGP', 'NGP']) expect(DEFAULT_SERIES[t]).not.toContain('{T}');
    for (const t of INVOICE_SERIES) {
      expect(longestDocNo(DEFAULT_SERIES[t], 'ANYCODE').length).toBeLessThanOrEqual(GST_INVOICE_NO_MAX);
      expect(invalidSeriesPattern(t, DEFAULT_SERIES[t], 'ANYCODE')).toBeNull();
    }
  });
  it('uses the company pattern when set, the default when blank, and never for other series', () => {
    const settings = { numberPatterns: { INV: 'AC-{FY}-{N:4}', RGP: '  ', QT: 'X/{FY}/{N:3}' } };
    expect(seriesPattern('INV', settings)).toBe('AC-{FY}-{N:4}');
    expect(seriesPattern('RGP', settings)).toBe(DEFAULT_SERIES.RGP);
    expect(seriesPattern('QT', settings)).toBe(DEFAULT_SERIES.QT);
    expect(seriesPattern('INV', null)).toBe(DEFAULT_SERIES.INV);
    expect(seriesPattern('NOPE', settings)).toBeUndefined();
  });
  it('refuses patterns without one running number, without {FY}, or with stray tokens or characters', () => {
    expect(invalidSeriesPattern('RGP', 'RGP/{FY}', 'AC')).toMatch(/running number/);
    expect(invalidSeriesPattern('RGP', 'RGP/{FY}/{N:4}/{N:2}', 'AC')).toMatch(/running number/);
    expect(invalidSeriesPattern('RGP', 'RGP/{N:5}', 'AC')).toMatch(/\{FY\}/);
    expect(invalidSeriesPattern('RGP', '{T}/{T}/{FY}/{N:5}', 'AC')).toMatch(/at most once/);
    expect(invalidSeriesPattern('RGP', 'RGP/{FY}/{N:5}/{X}', 'AC')).toMatch(/Unknown token/);
    expect(invalidSeriesPattern('RGP', 'RGP {FY}/{N:5}', 'AC')).toMatch(/letters, digits/);
    expect(invalidSeriesPattern('RGP', '', 'AC')).toMatch(/Enter/);
  });
  it('keeps GST invoice numbers within 16 characters, counting the company code', () => {
    expect(invalidSeriesPattern('INV', '{T}/INV/{FY}/{N:4}', 'AC')).toBeNull(); // AC/INV/2627/9999 = 16
    expect(invalidSeriesPattern('INV', '{T}/INV/{FY}/{N:4}', 'ACME')).toMatch(/16 characters/);
    expect(invalidSeriesPattern('RGP', '{T}/RGP/{FY}/{N:5}', 'ACME')).toBeNull(); // gate passes are not GST invoices
  });
  it('keeps the branch code out of invoice patterns (one series per GSTIN), but allows it elsewhere', () => {
    for (const t of INVOICE_SERIES) expect(invalidSeriesPattern(t, '{B}/{FY}/{N:4}', 'AC')).toMatch(/cannot contain the branch code/);
    expect(invalidSeriesPattern('NGP', '{B}/NGP/{FY}/{N:4}', 'AC', 'PUNE')).toBeNull();
    expect(isInvoiceSeries('INV') && isInvoiceSeries('SINV') && isInvoiceSeries('FOC')).toBe(true);
    expect(isInvoiceSeries('DC') || isInvoiceSeries('RGP')).toBe(false);
  });
});
