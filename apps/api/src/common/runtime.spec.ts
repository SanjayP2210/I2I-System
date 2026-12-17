import { assertFonts, FONT_FILES, isProductionEnv, isStaging, processRole, realProviders, runsWorkers, startupChecks } from './runtime';
import { gspAdapterFor, FakeGspAdapter } from '../integrations/gsp.adapter';
import { FakeMessageAdapter, messageAdapterFor } from '../communication/message.adapter';
import { generatePassword, STAGING_SETTINGS } from '../staging/staging-data';

describe('runtime: staging mode, process role, fonts (docs/STAGING.md)', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it('staging is APP_ENV=staging; production rules apply only outside staging', () => {
    expect(isStaging({ APP_ENV: 'staging' })).toBe(true);
    expect(isStaging({})).toBe(false);
    expect(isProductionEnv({ NODE_ENV: 'production' })).toBe(true);
    expect(isProductionEnv({ NODE_ENV: 'production', APP_ENV: 'staging' })).toBe(false);
  });

  it('process role: all by default; api adds jobs only; an unknown role stops the process', () => {
    expect(processRole({})).toBe('all');
    expect(runsWorkers({ PROCESS_ROLE: 'worker' })).toBe(true);
    expect(runsWorkers({ PROCESS_ROLE: 'api' })).toBe(false);
    expect(() => processRole({ PROCESS_ROLE: 'web' })).toThrow(/all, api or worker/);
  });

  it('fonts: passes when all are there; names each missing file', () => {
    expect(() => assertFonts('/x', () => true)).not.toThrow();
    expect(() => assertFonts('/x', (p) => !p.includes('Gujarati-Bold'))).toThrow(/NotoSansGujarati-Bold\.ttf/);
    expect(FONT_FILES).toHaveLength(4);
    expect(() => assertFonts()).not.toThrow(); // the files in apps/api/assets/fonts
  });

  it('real providers are named; test providers and none are fine', () => {
    expect(realProviders({ gsp: { provider: 'HTTP' }, messaging: { emailProvider: 'SMTP', smsProvider: 'FAKE' } })).toEqual(['e-invoice provider HTTP', 'email provider SMTP']);
    expect(realProviders({ gsp: { provider: 'FAKE' }, messaging: { emailProvider: 'FAKE_FAIL' } })).toEqual([]);
    expect(realProviders(null)).toEqual([]);
    expect(realProviders(STAGING_SETTINGS)).toEqual([]);
  });

  it('staging refuses to start when a company has a real provider', async () => {
    const db = (settings: unknown) => ({ tenant: { findMany: async () => [{ code: 'ABC', settings }] } });
    await expect(startupChecks(db({ messaging: { emailProvider: 'SMTP' } }), { APP_ENV: 'staging' })).rejects.toThrow(/ABC \(email provider SMTP\)/);
    await expect(startupChecks(db({ gsp: { provider: 'FAKE' } }), { APP_ENV: 'staging' })).resolves.toBeUndefined();
    // Outside staging the providers are the company's choice.
    await expect(startupChecks(db({ messaging: { emailProvider: 'SMTP' } }), {})).resolves.toBeUndefined();
  });

  it('staging forces the test providers: real adapters refused, FAKE allowed even with NODE_ENV=production', () => {
    process.env.APP_ENV = 'staging';
    expect(() => gspAdapterFor('HTTP', { company: 't', settings: {} as never })).toThrow(/only the test providers/);
    expect(() => messageAdapterFor('SMTP', { settings: {} as never, password: '' })).toThrow(/only the test providers/);
    expect(gspAdapterFor('FAKE', undefined, 'production')).toBeInstanceOf(FakeGspAdapter);
    expect(messageAdapterFor('FAKE', undefined, 'production')).toBeInstanceOf(FakeMessageAdapter);
    delete process.env.APP_ENV;
    expect(() => gspAdapterFor('FAKE', undefined, 'production')).toThrow(/not used in production/);
  });

  it('seed passwords: 20 letters and digits, different each time', () => {
    const a = generatePassword();
    expect(a).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(generatePassword()).not.toBe(a);
  });
});
