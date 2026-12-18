import { Controller, Get, HttpCode, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { connect } from 'net';
import { redisOptions } from './integrations/job-queue';
import { Public } from './common/auth';
import { PrismaService } from './prisma.service';
import { isStaging } from './common/runtime';

/** The migration folders shipped with this build (prisma/migrations), or null when the folder is not there. */
export function shippedMigrations(dir = join(__dirname, '..', 'prisma', 'migrations')): string[] | null {
  if (!existsSync(dir)) return null;
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
}

/** What keeps the API from being ready: a failed migration, or one shipped but not applied (pure, unit tested). */
export function migrationProblems(applied: { name: string; finished: boolean; rolledBack: boolean }[], shipped: string[] | null): string[] {
  const out: string[] = [];
  if (applied.some((m) => !m.finished && !m.rolledBack)) out.push('a migration failed or is still running');
  if (shipped) {
    const done = new Set(applied.filter((m) => m.finished && !m.rolledBack).map((m) => m.name));
    const missing = shipped.filter((m) => !done.has(m));
    if (missing.length) out.push(`${missing.length} migration(s) not applied`);
  }
  return out;
}

/**
 * Asks Redis PING (RESP over a plain socket, with AUTH when the URL has a password): true when it answers +PONG
 * within the time. No client library, so the health check cannot hang on a client's own reconnect loop.
 */
export function pingRedis(url: string, timeoutMs = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    let o: ReturnType<typeof redisOptions>;
    try { o = redisOptions(url); } catch { resolve(false); return; }
    // 'localhost' can resolve to ::1 first while Redis listens on IPv4 only (a CI runner): ask the IPv4 address.
    const sock = connect({ host: o.host === 'localhost' ? '127.0.0.1' : o.host, port: o.port });
    let buf = '';
    const wanted = o.password ? 2 : 1;
    const done = (ok: boolean) => { sock.destroy(); resolve(ok); };
    sock.setTimeout(timeoutMs, () => done(false));
    sock.on('error', () => done(false));
    sock.on('connect', () => {
      const cmd = (...a: string[]) => `*${a.length}\r\n${a.map((x) => `$${Buffer.byteLength(x)}\r\n${x}\r\n`).join('')}`;
      sock.write((o.password ? cmd('AUTH', o.password) : '') + cmd('PING'));
    });
    sock.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split('\r\n').filter(Boolean);
      if (lines.some((l) => l.startsWith('-'))) return done(false);
      if (lines.length >= wanted) done(lines[wanted - 1] === '+PONG');
    });
  });
}

/** What keeps the API from being ready on the Redis side: nothing when REDIS_URL is not set (jobs run in the API). */
export async function redisProblems(url: string | undefined, ping: (u: string) => Promise<boolean> = pingRedis): Promise<string[]> {
  if (!url) return [];
  return (await ping(url)) ? [] : ['Redis does not answer'];
}

/**
 * Health checks (docs/STAGING.md, docs/DEPLOYMENT.md). Public; they say nothing about any company.
 * - GET /health: the container health check; the database answers.
 * - GET /health/live: the process is up (no database call); for a restart policy.
 * - GET /health/ready: the database answers, every migration of this build is applied, and (when REDIS_URL is set)
 *   Redis answers; 503 otherwise, so a load balancer sends no traffic to an API whose schema is behind or whose
 *   job queue is down.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService) {}

  @Public() @Get() async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', staging: isStaging() };
  }

  @Public() @Get('live') live() {
    return { status: 'ok' };
  }

  @Public() @Get('ready') @HttpCode(200) async ready() {
    let problems: string[];
    try {
      const rows = await this.prisma.$queryRaw<{ name: string; finished: boolean; rolled_back: boolean }[]>`
        SELECT migration_name AS name, finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS rolled_back FROM _prisma_migrations`;
      problems = migrationProblems(rows.map((r) => ({ name: r.name, finished: r.finished, rolledBack: r.rolled_back })), shippedMigrations());
    } catch {
      problems = ['the database does not answer'];
    }
    problems.push(...(await redisProblems(process.env.REDIS_URL)));
    if (problems.length) throw new ServiceUnavailableException({ code: 'NOT_READY', message: `Not ready: ${problems.join('; ')}` });
    return { status: 'ready' };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
