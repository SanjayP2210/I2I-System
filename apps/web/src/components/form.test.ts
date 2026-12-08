import { describe, expect, it } from 'vitest';
import { blankToNull } from './form';

describe('blankToNull', () => {
  it('turns blank and whitespace strings into null so a cleared field is saved as cleared', () => {
    expect(blankToNull({ gstin: '', city: '  ', name: 'A' })).toEqual({ gstin: null, city: null, name: 'A' });
  });
  it('keeps numbers, booleans and non-blank strings', () => {
    expect(blankToNull({ creditDays: 0, isActive: false, code: 'P1' })).toEqual({ creditDays: 0, isActive: false, code: 'P1' });
  });
});
