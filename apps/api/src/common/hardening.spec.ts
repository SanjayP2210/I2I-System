import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { corsOrigins, defaultRateRules, rateLimiter } from './security';
import { MemoryWindowStore } from './window-store';
import { redact, redactText, REDACTED, logLine, logContext } from './logging';
import { checkedUpload, sniff } from './uploads';
import { refreshExpiry, sessionMaxDays } from '../auth/sessions.service';
import { migrationProblems } from '../health';

const SRC = join(__dirname, '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : [];
});
const sources = files(SRC).map((p) => ({ p: p.slice(SRC.length + 1).replace(/\\/g, '/'), s: readFileSync(p, 'utf8') }));

describe('6f hardening', () => {
  describe('rate limits', () => {
    const rule = (m: string, p: string) => defaultRateRules({}).find((r) => r.match(m, p))?.name;
    it('sign-in and token routes fall under the tight auth rule; files under heavy; the rest under api; health under none', () => {
      expect(rule('POST', '/api/v1/auth/login')).toBe('auth');
      expect(rule('POST', '/api/v1/auth/refresh')).toBe('auth');
      expect(rule('GET', '/api/v1/auth/me')).toBe('api');
      expect(rule('POST', '/api/v1/import/parties')).toBe('heavy');
      expect(rule('GET', '/api/v1/masters/items/export')).toBe('heavy');
      expect(rule('GET', '/api/v1/print/invoices/1')).toBe('heavy');
      expect(rule('GET', '/api/v1/accounts/tds-return/26q')).toBe('heavy');
      expect(rule('GET', '/api/v1/masters/items')).toBe('api');
      expect(rule('GET', '/api/v1/health/ready')).toBeUndefined();
      expect(rule('GET', '/index.html')).toBeUndefined();
    });
    it('limits come from the environment', () => {
      expect(defaultRateRules({ RATE_AUTH_MAX: '5', RATE_AUTH_WINDOW_SECONDS: '10' })[0]).toMatchObject({ max: 5, windowMs: 10_000 });
      expect(defaultRateRules({ RATE_AUTH_MAX: 'x' })[0].max).toBe(30);
    });
    it('the limiter answers 429 with Retry-After past the limit, per client address', async () => {
      const env = process.env.RATE_LIMIT;
      process.env.RATE_LIMIT = 'on';
      const mw = rateLimiter([{ name: 'x', match: () => true, max: 2, windowMs: 60_000 }], new MemoryWindowStore());
      const run = (ip: string) => new Promise<{ passed: boolean; res: any }>((done) => {
        const res: any = { headers: {} as Record<string, string>, code: 0, body: null, setHeader(k: string, v: string) { this.headers[k] = v; return this; }, status(c: number) { this.code = c; return this; }, json(b: unknown) { this.body = b; done({ passed: false, res: this }); return this; } };
        mw({ method: 'GET', path: '/api/v1/x', ip } as any, res, () => done({ passed: true, res }));
      });
      expect([(await run('1.1.1.1')).passed, (await run('1.1.1.1')).passed]).toEqual([true, true]);
      const third = await run('1.1.1.1');
      expect([third.passed, third.res.code, third.res.body.code]).toEqual([false, 429, 'RATE_LIMITED']);
      expect(Number(third.res.headers['Retry-After'])).toBeGreaterThan(0);
      expect((await run('2.2.2.2')).passed).toBe(true);
      process.env.RATE_LIMIT = env;
    });
    it('CORS: a list when CORS_ORIGINS is set, any origin otherwise', () => {
      expect(corsOrigins('https://a.example, https://b.example')).toEqual(['https://a.example', 'https://b.example']);
      expect(corsOrigins('')).toBe(true);
    });
  });

  describe('logs never hold a secret', () => {
    it('masks secret keys at any depth, and keeps harmless look-alikes', () => {
      const out = redact({ username: 'u1', password: 'p', nested: { newPassword: 'p', refreshToken: 't', smtpPassword: 's', apiKey: 'k' }, passedQty: 3, footprint: 'x' }) as any;
      expect(out).toEqual({ username: 'u1', password: REDACTED, nested: { newPassword: REDACTED, refreshToken: REDACTED, smtpPassword: REDACTED, apiKey: REDACTED }, passedQty: 3, footprint: 'x' });
    });
    it('masks bearer tokens, JWTs, connection-string passwords and key=value secrets in text', () => {
      const text = redactText('Authorization: Bearer abcdefghijklmnop eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIz postgresql://erp:hunter22@db:5432/erp password=hunter22 {"token":"abc123"}');
      expect(text).not.toMatch(/abcdefghijklmnop|eyJhbGci|hunter22|abc123/);
    });
    it('a JSON log line carries the request\'s correlation id and user', () => {
      const line = logContext.run({ correlationId: 'corr-12345678', userId: 'u', tenantId: 't' }, () => JSON.parse(logLine('log', 'saved password=abc', 'Test')));
      expect(line).toMatchObject({ level: 'log', context: 'Test', correlationId: 'corr-12345678', userId: 'u', tenantId: 't', msg: 'saved password=[redacted]' });
    });
    it('no log call in the code writes a password, token or secret variable', () => {
      const bad = sources.filter(({ p }) => !p.startsWith('staging/') && !p.startsWith('onboarding/'))
        .flatMap(({ p, s }) => s.split('\n').map((l, i) => ({ p, i: i + 1, l })))
        .filter(({ l }) => /(log|warn|error|debug|verbose)\(.*\$\{[^}]*(password|passwd|secret|token)\b/i.test(l));
      expect(bad.map((b) => `${b.p}:${b.i}`)).toEqual([]);
    });
  });

  describe('uploads', () => {
    const xlsx = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    it('the type comes from the bytes, not the name', () => {
      expect(sniff(xlsx)).toBe('xlsx');
      expect(sniff(Buffer.from('code,name\nA,Ä\n'))).toBe('csv');
      expect(sniff(Buffer.from([0x4d, 0x5a, 0, 0]))).toBeNull();
      expect(sniff(Buffer.from([0xff, 0xfe, 0x41]))).toBeNull();
    });
    it('refuses a missing, empty or wrong-kind file', () => {
      expect(() => checkedUpload(undefined)).toThrow('Choose a file');
      expect(() => checkedUpload({ buffer: Buffer.alloc(0) })).toThrow('empty');
      expect(() => checkedUpload({ buffer: Buffer.from('a,b') }, ['xlsx'])).toThrow('Excel');
      expect(checkedUpload({ buffer: xlsx }, ['xlsx'])).toBe('xlsx');
    });
    it('every file upload route sets the upload limits and checks the bytes', () => {
      const routes = sources.filter(({ s }) => s.includes("FileInterceptor('file'"));
      expect(routes.length).toBeGreaterThan(0);
      for (const { p, s } of routes) {
        expect([p, (s.match(/FileInterceptor\('file'\)/g) ?? []).length]).toEqual([p, 0]);
        expect([p, s.includes('checkedUpload(')]).toEqual([p, true]);
      }
    });
  });

  describe('sessions', () => {
    const day = 86_400_000;
    it('a refresh never pushes a session past its absolute end', () => {
      const signedIn = new Date('2026-01-01T00:00:00Z');
      const env = { REFRESH_TOKEN_DAYS: '30', SESSION_MAX_DAYS: '90' };
      expect(refreshExpiry(signedIn, signedIn.getTime() + 10 * day, env).getTime()).toBe(signedIn.getTime() + 40 * day);
      expect(refreshExpiry(signedIn, signedIn.getTime() + 80 * day, env).getTime()).toBe(signedIn.getTime() + 90 * day);
      expect(sessionMaxDays({})).toBe(90);
    });
  });

  describe('readiness', () => {
    it('is not ready on a failed or a missing migration', () => {
      const ok = { name: 'a', finished: true, rolledBack: false };
      expect(migrationProblems([ok], ['a'])).toEqual([]);
      expect(migrationProblems([ok, { name: 'b', finished: false, rolledBack: false }], ['a', 'b'])).toHaveLength(2);
      expect(migrationProblems([ok], ['a', 'c'])).toEqual(['1 migration(s) not applied']);
      expect(migrationProblems([ok], null)).toEqual([]);
    });
  });

  describe('tenant from the token only', () => {
    it('no request body, query, parameter or header names a tenant id', () => {
      const bad = sources.flatMap(({ p, s }) => s.split('\n').map((l, i) => ({ p, i: i + 1, l })))
        .filter(({ l }) => /@(Is\w+|ValidateNested|Type)\(.*\)\s+(tenantId|tenant_id|tid)\??\s*:|@(Body|Query|Param|Headers)\(['"](tenantId|tenant_id|x-tenant[\w-]*)['"]\)|(body|query|params)\.(tenantId|tenant_id)\b|headers\[['"]x-tenant/i.test(l));
      expect(bad.map((b) => `${b.p}:${b.i}`)).toEqual([]);
    });
  });
});
