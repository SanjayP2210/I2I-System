import { randomBytes } from 'crypto';
import { e2eDatabaseUrl } from './e2e-db';

// Runs in every test file before any app module is imported: point Prisma at the e2e database and use a
// throwaway signing secret, so nothing from apps/api/.env (dev database, dev secret) is used by the suite.
process.env.DATABASE_URL = e2eDatabaseUrl();
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.ACCESS_TOKEN_TTL = '15m';
process.env.REFRESH_TOKEN_DAYS = '30';
