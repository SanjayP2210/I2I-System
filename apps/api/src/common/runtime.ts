import { existsSync } from 'fs';
import { join } from 'path';
import { GSP_PROVIDERS, isGspProvider, isMessageProvider, MESSAGE_PROVIDERS } from '@erp/shared';

/**
 * How this process runs (staging deploy, docs/STAGING.md). Read from the environment only, never from a request.
 *
 * APP_ENV=staging: a test site with sample data. Only the test providers (FAKE) are used for e-invoice, email and SMS;
 * the app refuses to start when a company has a real provider chosen, and refuses to save one. NODE_ENV stays
 * `production` there (fast, no dev tooling), so "production" in the provider rules means NODE_ENV=production and not
 * staging.
 *
 * PROCESS_ROLE: all (default: web requests and background jobs in one process, as on a developer machine), api (web
 * requests only; jobs are queued in Redis for the worker) or worker (background jobs only, no HTTP port).
 */
export type ProcessRole = 'all' | 'api' | 'worker';
type Env = Record<string, string | undefined>;

export const isStaging = (env: Env = process.env) => env.APP_ENV === 'staging';
export const isProductionEnv = (env: Env = process.env) => env.NODE_ENV === 'production' && !isStaging(env);

export function processRole(env: Env = process.env): ProcessRole {
  const r = (env.PROCESS_ROLE || 'all').trim().toLowerCase();
  if (r === 'all' || r === 'api' || r === 'worker') return r;
  throw new Error(`PROCESS_ROLE must be all, api or worker (got "${env.PROCESS_ROLE}")`);
}
/** Whether this process takes jobs off the queue. With PROCESS_ROLE=api it only adds them (Redis); the worker runs them. */
export const runsWorkers = (env: Env = process.env) => processRole(env) !== 'api';

/** The PDF fonts (print/pdf-text.ts), at apps/api/assets/fonts: beside dist in the build and in the Docker image. */
export const FONT_DIR = join(__dirname, '..', '..', 'assets', 'fonts');
export const FONT_FILES = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf', 'NotoSansGujarati-Regular.ttf', 'NotoSansGujarati-Bold.ttf'] as const;

/** Throws a clear error naming the missing font files, so a broken image fails at start and not at the first print. */
export function assertFonts(dir = FONT_DIR, exists: (p: string) => boolean = existsSync) {
  const missing = FONT_FILES.filter((f) => !exists(join(dir, f)));
  if (missing.length) {
    throw new Error(`PDF fonts missing in ${dir}: ${missing.join(', ')}. Copy apps/api/assets beside dist (see apps/api/Dockerfile).`);
  }
}

/** What in a company's settings is a real (not test) provider: the reasons staging refuses it. Empty when all is fine. */
export function realProviders(settings: unknown): string[] {
  const s = (settings ?? {}) as { gsp?: { provider?: string; enabled?: boolean }; messaging?: { emailProvider?: string; smsProvider?: string } };
  const out: string[] = [];
  const gsp = s.gsp?.provider ?? '';
  if (gsp && isGspProvider(gsp) && !GSP_PROVIDERS[gsp].test) out.push(`e-invoice provider ${gsp}`);
  for (const [label, p] of [['email', s.messaging?.emailProvider ?? ''], ['SMS', s.messaging?.smsProvider ?? '']] as const) {
    if (p && isMessageProvider(p) && !MESSAGE_PROVIDERS[p].test) out.push(`${label} provider ${p}`);
  }
  return out;
}

/** The message staging shows when a real provider is chosen or about to be used. */
export const STAGING_PROVIDER_REFUSAL = 'Staging uses only the test providers (FAKE): real e-invoice, email and SMS providers are switched off here';

interface TenantReader { tenant: { findMany(args: { select: { code: true; settings: true } }): Promise<{ code: string; settings: unknown }[]> } }

/**
 * Checks before the API or the worker starts. Always: the PDF fonts are there. In staging: no company has a real
 * provider chosen (else the process stops with the companies and providers named).
 */
export async function startupChecks(db: TenantReader, env: Env = process.env) {
  processRole(env);
  assertFonts();
  if (!isStaging(env)) return;
  const bad = (await db.tenant.findMany({ select: { code: true, settings: true } }))
    .map((t) => ({ code: t.code, real: realProviders(t.settings) }))
    .filter((t) => t.real.length);
  if (bad.length) {
    throw new Error(`APP_ENV=staging but a real provider is configured: ${bad.map((t) => `${t.code} (${t.real.join(', ')})`).join('; ')}. ` +
      'Set those companies to the FAKE test provider, or reset staging (docs/STAGING.md).');
  }
}
