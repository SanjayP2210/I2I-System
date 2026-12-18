import { randomBytes } from 'crypto';
import { runDatabaseName, urlFor } from './e2e-db';

// Runs in every test file before any app module is imported: point Prisma at this run's own database and use a
// throwaway signing secret, so nothing from apps/api/.env (dev database, dev secret) is used by the suite.
process.env.DATABASE_URL = urlFor(runDatabaseName());
// GSP jobs (slice 2d-2): a throwaway credentials key, short back-off, and this run's own BullMQ key prefix when
// REDIS_URL is set (CI), so runs never share a queue. Without REDIS_URL the jobs run in-process.
process.env.GSP_CREDENTIALS_KEY = randomBytes(32).toString('hex');
process.env.GSP_RETRY_DELAY_MS = '20';
// 6d: no scheduler in the tests: they call the tick themselves.
process.env.JOBS_TICK_MS = '0';
process.env.QUEUE_PREFIX = runDatabaseName();
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.ACCESS_TOKEN_TTL = '15m';
process.env.REFRESH_TOKEN_DAYS = '30';
// 6f: the request rate limit is per client address and the suite sends thousands of requests from one; security.e2e
// turns it on for its own checks. No request log lines in the test output.
process.env.RATE_LIMIT = 'off';
process.env.LOG_REQUESTS = 'off';
// Pre-go-live: with REDIS_URL set (CI) the rate limits and the sign-in lock per address count in Redis. Each test
// file gets its own key prefix, as each had its own counters in memory before, so one file's failed sign-ins never
// lock the next file's address.
process.env.LIMIT_PREFIX = `${runDatabaseName()}-${randomBytes(4).toString('hex')}`;
