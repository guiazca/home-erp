import { defineConfig } from '@playwright/test';

// Tests of the web app. Two kinds live under e2e/:
//   - storybook helpers (e2e/storybook): need the Storybook at STORYBOOK_URL (pnpm storybook);
//   - screen tests (e2e/screens): need the API and the web app, on a development database.
// The API and the web app start on their own if they are not running; the screen
// tests reset the development database first (see e2e/screens/reset-database.ts).
export default defineConfig({
  testDir: '.',
  use: {
    baseURL: process.env.STORYBOOK_URL ?? 'http://localhost:6006',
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
