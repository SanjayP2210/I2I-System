import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DEFAULT_JOB, indiaTime, isJobCode, JOB_CODES, JobCode, jobDue, jobParamProblems, jobParams, JOBS, JobTrigger } from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { listPage, paging } from '../common/list';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { MessageService, QueuedMessage } from '../communication/message.service';
import { JobOutcome, JobQueue } from '../integrations/job-queue';
import { JobRunners } from './job-runners';
import type { JobRunsQuery, UpdateJobDto } from './jobs.module';

/** The queue of the scheduled jobs: its own instance, beside e-invoices and messages. */
@Injectable()
export class ScheduledJobQueue extends JobQueue {}

const ENTITY = 'sys.scheduled_job';
const DAY = 86_400_000;
const MAX_ATTEMPTS = 3;
/** How often the scheduler looks for jobs that are due (JOBS_TICK_MS; 0 turns the scheduler off). */
const tickMs = () => Number(process.env.JOBS_TICK_MS ?? 15 * 60_000);

/**
 * Scheduled jobs (6d). A tick (a BullMQ job scheduler with Redis, a timer without it) looks at every company's switched-on
 * jobs and puts those whose hour has come in the queue, once a day each: the run log's unique key lets only one server
 * do it. A run works out what to tell and whom (JobRunners), then writes the messages, the counts and the audit row in
 * one transaction and hands the messages to the Communication module, so a run that is tried again never sends twice.
 * A person told by the same job within its repeat days is left out. An Admin may run a job now, also one that is off.
 */
@Injectable()
export class ScheduledJobsService implements OnModuleInit {
  private readonly log = new Logger('ScheduledJobs');
  constructor(private prisma: PrismaService, private audit: AuditService, private queue: ScheduledJobQueue, private messages: MessageService, private runners: JobRunners) {}

  onModuleInit() {
    this.queue.start('scheduled-jobs', (id, attempt) => this.process(id, attempt));
    if (tickMs() > 0) this.queue.every(tickMs(), async () => { await this.tick(new Date()); });
  }

  // ---------------------------------------------------------------- settings

  private code(v: string): JobCode {
    if (!isJobCode(v)) throw new NotFoundException('Job not found');
    return v;
  }

  /** Every job with its switch, hour, limits and last run. */
  async list(u: AuthUser) {
    const [settings, last] = await Promise.all([
      this.prisma.jobSetting.findMany({ where: { tenantId: u.tenantId } }),
      this.prisma.jobRun.findMany({ where: { tenantId: u.tenantId }, orderBy: [{ job: 'asc' }, { createdAt: 'desc' }], distinct: ['job'] }),
    ]);
    return {
      items: JOB_CODES.map((code) => {
        const s = settings.find((x) => x.job === code);
        return { code, label: JOBS[code].label, description: JOBS[code].description, params: JOBS[code].params, enabled: s?.enabled ?? DEFAULT_JOB.enabled, runAtHour: s?.runAtHour ?? DEFAULT_JOB.runAtHour, values: jobParams(code, s?.params), rowVersion: s?.rowVersion ?? 0, lastRun: last.find((r) => r.job === code) ?? null };
      }),
    };
  }

  async update(u: AuthUser, job: string, dto: UpdateJobDto) {
    const code = this.code(job);
    const bad = jobParamProblems(code, dto.values ?? {});
    if (bad.length) throw new BadRequestException({ code: 'VALIDATION_FAILED', message: bad.map((b) => b.message).join('; '), fieldErrors: bad });
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.jobSetting.findUnique({ where: { tenantId_job: { tenantId: u.tenantId, job: code } } });
      const data = { enabled: dto.enabled, runAtHour: dto.runAtHour, params: { ...jobParams(code, before?.params), ...(dto.values ?? {}) } };
      if (before) assertVersionMatched((await tx.jobSetting.updateMany({ where: { tenantId: u.tenantId, job: code, rowVersion: dto.rowVersion }, data: { ...data, ...versionBump(u) } })).count);
      else {
        if (dto.rowVersion !== 0) assertVersionMatched(0);
        await tx.jobSetting.create({ data: { ...data, tenantId: u.tenantId, job: code, createdBy: u.userId, updatedBy: u.userId } });
      }
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'UPDATE', entity: ENTITY, entityId: before?.id, before: before ? { enabled: before.enabled, runAtHour: before.runAtHour, params: before.params } : undefined, after: { job: code, ...data } }, tx);
    });
    return (await this.list(u)).items.find((j) => j.code === code)!;
  }

  async runs(u: AuthUser, q: JobRunsQuery) {
    const p = paging(q);
    const where = { tenantId: u.tenantId, ...(q.job ? { job: q.job } : {}), ...(q.status ? { status: q.status } : {}) };
    const [rows, total] = await Promise.all([this.prisma.jobRun.findMany({ where, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip }), this.prisma.jobRun.count({ where })]);
    const ids = [...new Set(rows.map((r) => r.requestedBy).filter(Boolean))] as string[];
    const users = ids.length ? await this.prisma.user.findMany({ where: { tenantId: u.tenantId, id: { in: ids } }, select: { id: true, fullName: true } }) : [];
    return listPage(rows.map((r) => ({ ...r, jobLabel: JOBS[r.job as JobCode]?.label ?? r.job, requestedByName: users.find((x) => x.id === r.requestedBy)?.fullName ?? null })), total, p);
  }

  // ---------------------------------------------------------------- starting a run

  /** Run now (an Admin's button): queued at once, whether or not the job is switched on. One at a time. */
  async runNow(u: AuthUser, job: string) {
    const code = this.code(job);
    const run = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`${u.tenantId}:job:${code}`}))`;
      const busy = await tx.jobRun.findFirst({ where: { tenantId: u.tenantId, job: code, status: { in: ['QUEUED', 'RUNNING'] }, createdAt: { gte: new Date(Date.now() - 3_600_000) } }, select: { id: true } });
      if (busy) throw new BadRequestException({ code: 'JOB_RUNNING', message: `${JOBS[code].label} is running already` });
      const r = await this.newRun(tx, u.tenantId, code, 'MANUAL', new Date(), u.userId);
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'RUN', entity: ENTITY, entityId: r.id, after: { job: code } }, tx);
      return r;
    });
    await this.hand(run.id, u.tenantId);
    return this.prisma.jobRun.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: run.id } });
  }

  private newRun(db: Prisma.TransactionClient, tenantId: string, job: JobCode, trigger: JobTrigger, now: Date, requestedBy: string | null) {
    const date = new Date(indiaTime(now).date);
    return db.jobRun.create({ data: { tenantId, job, trigger, runDate: date, scheduleKey: trigger === 'SCHEDULE' ? `${job}:${indiaTime(now).date}` : null, requestedBy, createdBy: requestedBy, updatedBy: requestedBy } });
  }

  /** Puts a run in the queue; one the queue cannot take is marked failed. */
  private async hand(id: string, tenantId: string) {
    try { await this.queue.add(id, MAX_ATTEMPTS); } catch (e) {
      this.log.error(`Run ${id} not queued: ${(e as Error).message}`);
      await this.prisma.jobRun.updateMany({ where: { id, tenantId, status: 'QUEUED' }, data: { status: 'FAILED', error: 'The job queue did not take it', finishedAt: new Date() } });
    }
  }

  /** Queues every job that is due now, for every active company. Returns how many. */
  async tick(now: Date): Promise<number> {
    const settings = await this.prisma.jobSetting.findMany({ where: { enabled: true } });
    if (!settings.length) return 0;
    const active = new Set((await this.prisma.tenant.findMany({ where: { id: { in: settings.map((s) => s.tenantId) }, isActive: true }, select: { id: true } })).map((t) => t.id));
    let n = 0;
    for (const s of settings) {
      if (!active.has(s.tenantId) || !isJobCode(s.job)) continue;
      const last = await this.prisma.jobRun.findFirst({ where: { tenantId: s.tenantId, job: s.job, trigger: 'SCHEDULE' }, orderBy: { runDate: 'desc' }, select: { runDate: true } });
      if (!jobDue({ enabled: s.enabled, runAtHour: s.runAtHour, lastRunDate: last?.runDate.toISOString().slice(0, 10) ?? null }, now)) continue;
      try {
        await this.hand((await this.newRun(this.prisma, s.tenantId, s.job, 'SCHEDULE', now, null)).id, s.tenantId);
        n++;
      } catch (e) {
        // Another server took it a moment ago (the unique schedule key).
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    return n;
  }

  // ---------------------------------------------------------------- one run

  async process(id: string, attempt: number): Promise<JobOutcome> {
    // tenant-scan: ok queue job: the id comes from the queue, not from a user; every write below uses the run's own tenantId
    const run = await this.prisma.jobRun.findUnique({ where: { id } });
    if (!run || !['QUEUED', 'RUNNING'].includes(run.status) || !isJobCode(run.job)) return 'DONE';
    const { tenantId, job } = run;
    const now = new Date();
    await this.prisma.jobRun.update({ where: { tenantId: tenantId, id }, data: { status: 'RUNNING', attempts: attempt, startedAt: run.startedAt ?? now } });
    try {
      const s = await this.prisma.jobSetting.findUnique({ where: { tenantId_job: { tenantId, job } } });
      if (run.trigger === 'SCHEDULE' && !s?.enabled) {
        await this.prisma.jobRun.update({ where: { tenantId: tenantId, id }, data: { status: 'SKIPPED', error: 'Switched off before it ran', finishedAt: new Date() } });
        return 'DONE';
      }
      const p = jobParams(job, s?.params);
      const plan = await this.runners.plan(job, tenantId, p, now);
      // With nothing to send, an email provider is not needed: a quiet day is not a failure.
      const provider = plan.mails.length ? await this.messages.provider(this.prisma, tenantId, 'EMAIL') : null;
      const queued = await this.prisma.$transaction(async (tx) => {
        const since = new Date(now.getTime() - ((p.repeatDays ?? 1) * DAY - DAY / 2));
        const recent = plan.mails.length && job !== 'DAILY_DIGEST' ? new Set((await tx.message.findMany({ where: { tenantId, jobKey: { in: plan.mails.map((m) => `${job}|${m.key}`) }, createdAt: { gte: since }, status: { in: ['QUEUED', 'SENT'] } }, select: { jobKey: true } })).map((m) => m.jobKey)) : new Set<string | null>();
        const out: QueuedMessage[] = [];
        for (const m of plan.mails.filter((x) => !recent.has(`${job}|${x.key}`))) {
          out.push(await tx.message.create({
            data: {
              tenantId, branchId: m.branchId, channel: 'EMAIL', purpose: 'TRANSACTIONAL', address: m.address, subject: m.subject, body: m.body, provider: provider!.name, maxAttempts: provider!.settings.maxAttempts,
              jobRunId: id, jobKey: `${job}|${m.key}`, queuedBy: run.requestedBy, createdBy: run.requestedBy, updatedBy: run.requestedBy,
            }, select: { id: true, tenantId: true, maxAttempts: true },
          }));
        }
        const counts = { found: plan.found, messages: out.length, skippedRecent: plan.mails.length - out.length, skippedNoAddress: plan.noAddress };
        // The run is closed in the transaction that writes its messages: a second attempt finds it done.
        assertVersionMatched((await tx.jobRun.updateMany({ where: { tenantId: tenantId, id, status: 'RUNNING' }, data: { status: 'DONE', error: null, finishedAt: new Date(), ...counts } })).count);
        await this.audit.log({ tenantId, userId: run.requestedBy ?? undefined, action: 'RUN_DONE', entity: ENTITY, entityId: id, after: { job, trigger: run.trigger, ...counts } }, tx);
        return out;
      }, { timeout: 60_000 });
      await this.messages.dispatch(queued);
      return 'DONE';
    } catch (e) {
      const refused = e instanceof HttpException;
      const error = (refused ? ((e.getResponse() as { message?: string }).message ?? e.message) : 'The job stopped on an error; see the server log').slice(0, 500);
      if (!refused) this.log.error(`Run ${id} (${job}) attempt ${attempt}: ${(e as Error).stack ?? (e as Error).message}`);
      const again = !refused && attempt < MAX_ATTEMPTS;
      await this.prisma.jobRun.updateMany({ where: { tenantId: tenantId, id, status: 'RUNNING' }, data: { error, ...(again ? {} : { status: 'FAILED', finishedAt: new Date() }) } });
      if (!again) {
        await this.audit.log({ tenantId, userId: run.requestedBy ?? undefined, action: 'RUN_FAILED', entity: ENTITY, entityId: id, after: { job, attempt }, reason: error });
        await this.queue.deadLetter(id, error).catch((x: unknown) => this.log.error(`Dead letter of ${id}: ${(x as Error).message}`));
      }
      return again ? 'RETRY' : 'DONE';
    }
  }
}
