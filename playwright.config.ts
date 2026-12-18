import { defineConfig } from '@playwright/test';
import { randomBytes } from 'crypto';

/**
 * Phase-end browser path (14_BUILD_PLAN): one Playwright path per phase, on a throwaway database with sample data.
 * Run: npm run build && npx playwright test (Postgres from `npm run db:up`). PW_CHANNEL=msedge uses the installed Edge;
 * otherwise Playwright's Chromium (`npx playwright install chromium`).
 * The values below are made once in the main process; the web servers and test workers inherit them.
 */
process.env.UI_TENANT ??= 'UIDEMO';
process.env.UI_ADMIN_PASSWORD ??= `Ui-${randomBytes(9).toString('base64url')}`;
process.env.UI_CHECKER_PASSWORD ??= `Ck-${randomBytes(9).toString('base64url')}`;
process.env.UI_API_PORT ??= '3100';
process.env.JWT_SECRET ??= randomBytes(32).toString('hex');
const WEB_PORT = 5180;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    channel: process.env.PW_CHANNEL || undefined,
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    { command: 'node e2e/start-api.cjs', url: `http://localhost:${process.env.UI_API_PORT}/api/v1/health/live`, timeout: 180_000, reuseExistingServer: false, stdout: 'ignore', stderr: 'pipe' },
    {
      command: `npm run dev -w apps/web -- --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 120_000,
      reuseExistingServer: false,
      env: { API_URL: `http://localhost:${process.env.UI_API_PORT}` },
    },
  ],
});
