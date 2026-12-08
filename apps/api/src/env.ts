// Loads apps/api/.env (if present) before any module reads process.env. Must be the first import in main.ts.
// In Docker/production, variables come from the environment and the file is simply absent.
import { existsSync } from 'fs';
import { join } from 'path';

const file = join(__dirname, '..', '.env');
if (existsSync(file)) process.loadEnvFile(file);

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be set (at least 32 characters)');
}
