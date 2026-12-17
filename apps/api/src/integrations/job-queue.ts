import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { runsWorkers } from '../common/runtime';

/** What a job handler reports: DONE (succeeded or failed for good) or RETRY (try again after the back-off). */
export type JobOutcome = 'DONE' | 'RETRY';
export type JobHandler = (logId: string, attempt: number) => Promise<JobOutcome>;

/** Redis connection options from REDIS_URL (redis://[:password@]host:port[/db]). */
export function redisOptions(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname, port: Number(u.port || 6379), password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0, maxRetriesPerRequest: null,
  };
}

/** First back-off in milliseconds (GSP_RETRY_DELAY_MS, default 30 seconds); each later attempt waits twice as long. */
export const retryDelayMs = () => Number(process.env.GSP_RETRY_DELAY_MS ?? 30_000);

/**
 * Background jobs for the GSP calls (02 rule 9: slow or external work never runs inside the user's request). With
 * REDIS_URL set, jobs go to a BullMQ queue (Redis) with retries and exponential back-off; the worker runs in this
 * process. Without Redis (a developer machine without it, the Playwright path) the same handler runs in-process after
 * the request, with the same attempts and back-off, so the rules are the same. The job carries only the log id: the
 * handler reads everything else from int_einvoice_log.
 */
@Injectable()
export class JobQueue implements OnModuleDestroy {
  private readonly log = new Logger('JobQueue');
  private handler?: JobHandler;
  private queue?: Queue;
  private worker?: Worker;
  /** Jobs that failed for good (6c), kept for the operator: `<name>-dead`. Nothing works it; the log row is what users see. */
  private dead?: Queue;
  private name = '';
  private tickQueue?: Queue;
  private tickWorker?: Worker;
  private timer?: NodeJS.Timeout;
  private readonly running = new Set<Promise<void>>();
  private closed = false;

  readonly mode: 'bullmq' | 'inline' = process.env.REDIS_URL ? 'bullmq' : 'inline';

  /** Registers the handler and, with Redis, starts the worker. Called once by the e-invoice service. */
  start(name: string, handler: JobHandler) {
    this.handler = handler;
    this.name = name;
    if (this.mode !== 'bullmq') return;
    const connection = redisOptions(process.env.REDIS_URL as string);
    const prefix = process.env.QUEUE_PREFIX || 'erp';
    this.queue = new Queue(name, { connection, prefix });
    this.dead = new Queue(`${name}-dead`, { connection, prefix });
    // PROCESS_ROLE=api only adds jobs; the worker process (worker.ts) takes them off the queue.
    if (!runsWorkers()) return;
    this.worker = new Worker(name, async (job) => {
      const outcome = await handler(job.data.logId, job.attemptsMade + 1);
      if (outcome === 'RETRY') throw new Error('Retry');
    }, { connection, prefix, concurrency: 5 });
    this.worker.on('error', (e) => this.log.error(`Worker error: ${e.message}`));
  }

  /** Queues a job. Throws if the queue cannot take it (the caller marks the job failed, so a user can retry). */
  async add(logId: string, maxAttempts: number): Promise<void> {
    if (!this.handler) throw new Error('Job queue is not started');
    if (this.queue) {
      await this.queue.add('job', { logId }, { jobId: `${logId}-${Date.now()}`, attempts: maxAttempts, backoff: { type: 'exponential', delay: retryDelayMs() }, removeOnComplete: 1000, removeOnFail: 5000 });
      return;
    }
    const handler = this.handler;
    const p = (async () => {
      for (let attempt = 1; attempt <= maxAttempts && !this.closed; attempt++) {
        if (attempt > 1) await new Promise((r) => setTimeout(r, retryDelayMs() * 2 ** (attempt - 2)));
        if (this.closed) return;
        try {
          if ((await handler(logId, attempt)) === 'DONE') return;
        } catch (e) {
          this.log.error(`Job ${logId} attempt ${attempt}: ${(e as Error).message}`);
          return;
        }
      }
    })();
    this.running.add(p);
    void p.finally(() => this.running.delete(p));
  }

  /**
   * Runs `fn` every `ms` (6d). With Redis a BullMQ job scheduler, so of several servers one runs each tick; without it a
   * timer in this process. A tick that fails is logged and the next one runs.
   */
  every(ms: number, fn: () => Promise<void>) {
    const safe = async () => { try { await fn(); } catch (e) { this.log.error(`Tick of ${this.name}: ${(e as Error).message}`); } };
    if (this.mode !== 'bullmq') {
      this.timer = setInterval(() => { void safe(); }, ms);
      this.timer.unref();
      return;
    }
    const connection = redisOptions(process.env.REDIS_URL as string);
    const prefix = process.env.QUEUE_PREFIX || 'erp';
    const name = `${this.name}-tick`;
    if (!runsWorkers()) return;
    this.tickQueue = new Queue(name, { connection, prefix });
    this.tickWorker = new Worker(name, safe, { connection, prefix, concurrency: 1 });
    this.tickWorker.on('error', (e) => this.log.error(`Tick worker error: ${e.message}`));
    void this.tickQueue.upsertJobScheduler('tick', { every: ms }, { name: 'tick', opts: { removeOnComplete: 10, removeOnFail: 100 } }).catch((e: unknown) => this.log.error(`Scheduler of ${this.name} not set: ${(e as Error).message}`));
  }

  /** Puts a job that failed for good in the dead-letter queue (with Redis; else the log row alone keeps it). */
  async deadLetter(logId: string, reason: string): Promise<void> {
    await this.dead?.add('dead', { logId, reason: reason.slice(0, 500) }, { jobId: `${logId}-dead-${Date.now()}`, removeOnComplete: 5000 });
  }

  async onModuleDestroy() {
    this.closed = true;
    await Promise.allSettled([...this.running]);
    await this.worker?.close();
    await this.queue?.close();
    await this.dead?.close();
    if (this.timer) clearInterval(this.timer);
    await this.tickWorker?.close();
    await this.tickQueue?.close();
  }
}
