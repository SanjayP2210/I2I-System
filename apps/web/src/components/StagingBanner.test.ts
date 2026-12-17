import { describe, expect, it } from 'vitest';
import { isStagingBuild } from './StagingBanner';

describe('STAGING banner', () => {
  it('shows only in a staging build', () => {
    expect(isStagingBuild({ VITE_APP_ENV: 'staging' })).toBe(true);
    expect(isStagingBuild({ VITE_APP_ENV: 'production' })).toBe(false);
    expect(isStagingBuild({})).toBe(false);
  });
});
