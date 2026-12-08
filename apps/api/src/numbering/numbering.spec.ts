import { DEFAULT_SERIES, formatDocNo } from './numbering';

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
