import { randomBytes } from 'crypto';

/**
 * Every e2e run gets its own database, created by global-setup and dropped by global-teardown.
 *
 * Why: all runs used to share one database (erp_e2e) and each run emptied it at the start. A run started while
 * another was going (another session or terminal on the same machine) wiped the first run's test companies in the
 * middle of a suite, and that suite failed at once (2026-12-09: the whole sessions suite). With a database per run,
 * runs cannot see each other.
 *
 * E2E_DATABASE_URL names the server and the base name (default erp_e2e on the docker-compose Postgres). The base
 * must end in _e2e, and run databases are <base>_<UTC time>_<random>, so a misconfigured URL can never touch the dev
 * or a real database.
 */
const BASE_RE = /^[a-z0-9_]+_e2e$/;
const RUN_RE = /^([a-z0-9_]+_e2e)_(\d{14})_([a-f0-9]{6})$/;
/** A run database older than this is left over from a killed run: global-setup drops it. */
export const STALE_HOURS = 6;

export function e2eBaseUrl(): URL {
  const url = new URL(process.env.E2E_DATABASE_URL || 'postgresql://erp:erp@localhost:5433/erp_e2e');
  const base = url.pathname.replace(/^\//, '');
  if (!BASE_RE.test(base)) throw new Error(`E2E database name must end in "_e2e" (got "${base}"); runs create and drop databases named after it.`);
  return url;
}

export const e2eBaseName = () => e2eBaseUrl().pathname.replace(/^\//, '');

/** A new, unique run database name: <base>_<yyyymmddhhmmss>_<6 hex>. */
export function newRunName(now = new Date()): string {
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 14);
  return `${e2eBaseName()}_${stamp}_${randomBytes(3).toString('hex')}`;
}

/** True for a run database of this base that started more than STALE_HOURS ago. */
export function isStaleRun(name: string, now = new Date()): boolean {
  const m = RUN_RE.exec(name);
  if (!m || m[1] !== e2eBaseName()) return false;
  const s = m[2];
  const started = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12), +s.slice(12, 14));
  return now.getTime() - started > STALE_HOURS * 3600_000;
}

export const isRunName = (name: string) => RUN_RE.test(name);

export function urlFor(dbName: string): string {
  if (!isRunName(dbName) && dbName !== 'postgres') throw new Error(`Not an e2e run database: ${dbName}`);
  const url = e2eBaseUrl();
  url.pathname = `/${dbName}`;
  return url.toString();
}

/** Set by global-setup for this run; read by every test file (env-setup) and by global-teardown. */
export const RUN_ENV = 'E2E_RUN_DATABASE';

export function runDatabaseName(): string {
  const name = process.env[RUN_ENV];
  if (!name || !isRunName(name)) throw new Error(`${RUN_ENV} is not set: run the e2e tests through jest --config test/jest-e2e.json`);
  return name;
}
