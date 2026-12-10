import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': r('./src'),
      // Compile the shared catalog from source: the package's dist is CommonJS for the API.
      '@erp/shared': r('../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    // Same-origin API calls in dev; production serves the web build behind the same host as /api.
    proxy: { '/api': process.env.API_URL || 'http://localhost:3000' },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
