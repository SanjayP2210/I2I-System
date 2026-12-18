import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { limitPrefix, makeWindowStore, MemoryWindowStore, RedisLike, RedisWindowStore } from './window-store';
import { redisOptions } from '../integrations/job-queue';

/**
 * Pre-go-live: the request rate limits and the sign-in lock per address count in Redis when REDIS_URL is set, so
 * more than one API container can run; in memory only without it (development).
 */
describe('limit counters (window store)', () => {
  it('without REDIS_URL the store is in memory; with it, Redis', async () => {
    expect(makeWindowStore({}).kind).toBe('memory');
    const r = makeWindowStore({ REDIS_URL: 'redis://127.0.0.1:1/0', LIMIT_PREFIX: 'unit' });
    expect(r.kind).toBe('redis');
    await r.close();
  });

  it('the key prefix is LIMIT_PREFIX, else the queue prefix, else i2i', () => {
    expect(limitPrefix({ LIMIT_PREFIX: 'a', QUEUE_PREFIX: 'b' })).toBe('a:limit');
    expect(limitPrefix({ QUEUE_PREFIX: 'b' })).toBe('b:limit');
    expect(limitPrefix({})).toBe('i2i:limit');
  });

  it('memory: refused at the limit until the oldest hit ages out; add counts without checking', async () => {
    let now = 1_000_000;
    const s = new MemoryWindowStore(() => now);
    expect(await s.check('k', 2, 60_000, true)).toBe(0);
    now += 1_000;
    expect(await s.check('k', 2, 60_000, true)).toBe(0);
    expect(await s.check('k', 2, 60_000, true)).toBe(59_000);
    expect(await s.check('other', 2, 60_000, false)).toBe(0);
    now += 59_000;
    expect(await s.check('k', 2, 60_000, true)).toBe(0);
    await s.add('f', 60_000);
    expect(await s.check('f', 1, 60_000, false)).toBeGreaterThan(0);
  });

  it('a Redis error lets the request through (the database username lock still holds)', async () => {
    const down: RedisLike = { eval: () => Promise.reject(new Error('down')), scan: async () => ['0', []], del: async () => 0, disconnect: () => undefined };
    expect(await new RedisWindowStore(down, 'unit').check('k', 1, 1_000, true)).toBe(0);
  });

  it('sends the key with its prefix and the window to one atomic script', async () => {
    const calls: unknown[][] = [];
    const fake: RedisLike = { eval: async (...a) => { calls.push(a); return 1234; }, scan: async () => ['0', []], del: async () => 0, disconnect: () => undefined };
    const s = new RedisWindowStore(fake, 'p:limit', () => 5000);
    expect(await s.check('rate:auth:1.1.1.1', 30, 60_000, true)).toBe(1234);
    expect(calls[0].slice(1, 7)).toEqual([1, 'p:limit:rate:auth:1.1.1.1', 5000, 60_000, 30, '1']);
  });

  // Runs where Redis is (CI sets REDIS_URL): two stores stand for two API containers sharing one count.
  const withRedis = process.env.REDIS_URL ? describe : describe.skip;
  withRedis('against Redis', () => {
    const prefix = `unit-${randomUUID()}:limit`;
    const clients: Redis[] = [];
    const store = () => {
      const c = new Redis({ ...redisOptions(process.env.REDIS_URL!), maxRetriesPerRequest: 1 });
      clients.push(c);
      return new RedisWindowStore(c as unknown as RedisLike, prefix);
    };
    afterAll(async () => {
      await store().clear();
      await Promise.all(clients.map((c) => c.quit()));
    });

    it('two containers count together: the third request in the window is refused on either', async () => {
      const a = store(), b = store();
      expect(await a.check('rate:auth:9.9.9.9', 2, 60_000, true)).toBe(0);
      expect(await b.check('rate:auth:9.9.9.9', 2, 60_000, true)).toBe(0);
      const wait = await a.check('rate:auth:9.9.9.9', 2, 60_000, true);
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(60_000);
      expect(await b.check('rate:auth:9.9.9.9', 2, 60_000, false)).toBeGreaterThan(0);
      expect(await b.check('rate:auth:8.8.8.8', 2, 60_000, true)).toBe(0);
    });

    it('failed sign-ins added on one container lock the address on the other; the key expires with its window', async () => {
      const a = store(), b = store();
      for (let i = 0; i < 3; i++) await a.add('login-ip:7.7.7.7', 60_000);
      expect(await b.check('login-ip:7.7.7.7', 3, 60_000, false)).toBeGreaterThan(0);
      const ttl = await clients[clients.length - 1].pttl(`${prefix}:login-ip:7.7.7.7`);
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(60_000);
    });

    it('simultaneous requests never pass more than the limit', async () => {
      const a = store(), b = store();
      const results = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).check('rate:api:6.6.6.6', 5, 60_000, true)));
      expect(results.filter((w) => w === 0)).toHaveLength(5);
    });
  });
});
