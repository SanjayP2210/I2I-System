import { Controller, Get, HttpCode, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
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
 * Health checks (docs/STAGING.md, docs/DEPLOYMENT.md). Public; they say nothing about any company.
 * - GET /health: the container health check; the database answers.
 * - GET /health/live: the process is up (no database call); for a restart policy.
 * - GET /health/ready: the database answers and every migration of this build is applied; 503 otherwise, so a load
 *   balancer sends no traffic to an API whose schema is behind.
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
    if (problems.length) throw new ServiceUnavailableException({ code: 'NOT_READY', message: `Not ready: ${problems.join('; ')}` });
    return { status: 'ready' };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
