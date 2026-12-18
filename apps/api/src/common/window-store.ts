import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import { redisOptions } from '../integrations/job-queue';

/**
 * Sliding-window counters shared by every API container: the request rate limits (common/security.ts) and the
 * failed sign-ins per client address (auth/auth.module.ts). With REDIS_URL set they live in Redis, so two or more API
 * containers count together; without it (a developer machine) each process keeps them in memory. The username lock
 * is in the database (usr_user.locked_until) and was already shared.
 *
 * A window holds the times of the hits of one key; a key is refused once `max` hits are younger than `windowMs`,
 * until the oldest of them ages out. Redis keeps each key as a sorted set of hit times that expires with its window.
 */
export interface WindowStore {
  readonly kind: 'redis' | 'memory';
  /** Milliseconds until the key may go on (0 now). When 0 and `count` is true, this hit is counted in the same step. */
  check(key: string, max: number, windowMs: number, count: boolean): Promise<number>;
  /** Counts one hit (a failed sign-in) without checking. */
  add(key: string, windowMs: number): Promise<void>;
  /** Forgets every key of this store (tests). */
  clear(): Promise<void>;
  /** Closes the connection (app shutdown). */
  close(): Promise<void>;
}

/** The in-memory store: per process, the fallback when REDIS_URL is not set. */
export class MemoryWindowStore implements WindowStore {
  readonly kind = 'memory' as const;
  private hits = new Map<string, number[]>();
  constructor(private now: () => number = Date.now) {}

  private recent(key: string, windowMs: number, now: number) {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }

  async check(key: string, max: number, windowMs: number, count: boolean) {
    const now = this.now();
    const list = this.recent(key, windowMs, now);
    if (list.length >= max) return list[list.length - max] + windowMs - now;
    if (count) this.hits.set(key, [...list, now]);
    return 0;
  }

  async add(key: string, windowMs: number) {
    const now = this.now();
    this.hits.set(key, [...this.recent(key, windowMs, now), now]);
  }

  async clear() { this.hits.clear(); }
  async close() { /* nothing to close */ }
}

/**
 * Check and count in one step on the Redis server (a Lua script runs alone), so two containers can never both let
 * the last allowed request through. KEYS[1] the key; ARGV now, window, max, count (1 or 0), a unique member.
 */
export const CHECK_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local win = tonumber(ARGV[2])
local max = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - win)
local n = redis.call('ZCARD', key)
if n >= max then
  local oldest = redis.call('ZRANGE', key, n - max, n - max, 'WITHSCORES')
  return tonumber(oldest[2]) + win - now
end
if ARGV[4] == '1' then
  redis.call('ZADD', key, now, ARGV[5])
  redis.call('PEXPIRE', key, win)
end
return 0`;

/** The part of an ioredis client the store uses (a fake in the unit tests). */
export interface RedisLike {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
  scan(cursor: string, ...args: (string | number)[]): Promise<[string, string[]]>;
  del(...keys: string[]): Promise<number>;
  disconnect(): void;
}

/**
 * The Redis store. A Redis error never blocks a user: the check answers 0 (let through) and is logged; the username
 * lock in the database still holds, and GET /health/ready reports Redis down.
 */
export class RedisWindowStore implements WindowStore {
  readonly kind = 'redis' as const;
  private readonly log = new Logger('WindowStore');
  constructor(private client: RedisLike, private prefix: string, private now: () => number = Date.now) {}

  private k(key: string) { return `${this.prefix}:${key}`; }

  async check(key: string, max: number, windowMs: number, count: boolean) {
    try {
      const wait = await this.client.eval(CHECK_SCRIPT, 1, this.k(key), this.now(), windowMs, max, count ? '1' : '0', `${this.now()}-${randomUUID()}`);
      return Math.max(0, Number(wait) || 0);
    } catch (e) {
      this.log.warn(`Redis limit check failed, request let through: ${(e as Error).message}`);
      return 0;
    }
  }

  async add(key: string, windowMs: number) {
    // Counting without a check: a max no window reaches.
    await this.check(key, Number.MAX_SAFE_INTEGER, windowMs, true);
  }

  async clear() {
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${this.prefix}:*`, 'COUNT', 500);
      if (keys.length) await this.client.del(...keys);
      cursor = next;
    } while (cursor !== '0');
  }

  async close() { this.client.disconnect(); }
}

/** Key prefix: LIMIT_PREFIX, else QUEUE_PREFIX (one per e2e run), else i2i; then ":limit". */
export const limitPrefix = (env = process.env) => `${env.LIMIT_PREFIX || env.QUEUE_PREFIX || 'i2i'}:limit`;

/** Redis when REDIS_URL is set, memory otherwise. */
export function makeWindowStore(env = process.env): WindowStore {
  if (!env.REDIS_URL) return new MemoryWindowStore();
  const { maxRetriesPerRequest: _ignored, ...opts } = redisOptions(env.REDIS_URL);
  // A short command timeout and no offline queue: a limit check never waits long for a Redis that is down.
  const client = new Redis({ ...opts, lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: 500 });
  client.on('error', () => { /* logged per failed check; reconnects on its own */ });
  void client.connect().catch(() => undefined);
  return new RedisWindowStore(client as unknown as RedisLike, limitPrefix(env));
}

let shared: WindowStore | undefined;
/** The process's one store, made on first use. */
export const windowStore = (): WindowStore => (shared ??= makeWindowStore());
/** Closes the process's store, if one was made; the next use makes a new one. */
export async function closeWindowStore() {
  const s = shared;
  shared = undefined;
  await s?.close();
}
