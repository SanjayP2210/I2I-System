import { describe, expect, it } from 'vitest';
import { barScale, monthLabel, shortINR } from './managementChart';

describe('Management View chart (6e)', () => {
  it('the scale holds every value and zero, with round steps', () => {
    expect(barScale([0, 930])).toEqual({ top: 1000, bottom: 0, ticks: [0, 250, 500, 750, 1000] });
    const s = barScale([500, -120]);
    expect(s.bottom).toBeLessThanOrEqual(-120);
    expect(s.ticks).toContain(0);
    expect(barScale([]).top).toBeGreaterThan(0);
  });
  it('axis amounts are in lakh and crore, months short', () => {
    expect([500, 2500, 250000, 12500000, -100000].map(shortINR)).toEqual(['500', '2.5k', '2.5 L', '1.25 Cr', '-1 L']);
    expect(monthLabel('2026-08')).toBe('Aug 26');
  });
});
