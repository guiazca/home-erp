import { defineConfig } from '@playwright/test';

// Tests of the web app: screen tests under e2e/screens. They need the API and the web app,
// on a development database.
// The API and the web app start on their own if they are not running; the screen
// tests reset the development database first (see e2e/screens/reset-database.ts).

// Dedicated ports, so the tests never reuse a dev server started for other work.
// The web dev server proxies /api to the API on the same dedicated port.
process.env.API_PORT ??= '3433';
process.env.WEB_PORT ??= '5273';
process.env.VITE_API_URL ??= `http://127.0.0.1:${process.env.API_PORT}`;

export default defineConfig({
  testDir: '.',
  // One worker: every screen spec resets the same development database in beforeAll,
  // so parallel workers would reset it under each other.
  workers: 1,
  use: {
    baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT}`,
  },
  webServer: [
    {
      // No watch mode: regenerating the Prisma client during a reset would restart it mid-test.
      command: 'pnpm exec nest start',
      cwd: '../../api',
      port: Number(process.env.API_PORT),
      // A server already on this port is not reused: it could be another session's process on another database.
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'pnpm dev',
      cwd: '..',
      port: Number(process.env.WEB_PORT),
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
