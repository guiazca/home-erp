import { defineConfig } from '@playwright/test';

// End-to-end tests of the web app. The Storybook must be running (pnpm storybook);
// the tests open its stories through STORYBOOK_URL. See e2e/storybook/.
export default defineConfig({
  testDir: '.',
  use: {
    baseURL: process.env.STORYBOOK_URL ?? 'http://localhost:6006',
  },
});
