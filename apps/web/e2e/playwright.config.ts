import { defineConfig } from '@playwright/test';

// Tests of the web app: screen tests under e2e/screens. They need the API and the web app,
// on a development database.
// The API and the web app start on their own if they are not running; the screen
// tests reset the development database first (see e2e/screens/reset-database.ts).
export default defineConfig({
  testDir: '.',
  use: {
    baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}`,
  },
  webServer: [
    {
      // No watch mode: regenerating the Prisma client during a reset would restart it mid-test.
      command: 'pnpm exec nest start',
      cwd: '../../api',
      port: Number(process.env.API_PORT ?? 3333),
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'pnpm dev',
      cwd: '..',
      port: Number(process.env.WEB_PORT ?? 5173),
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
