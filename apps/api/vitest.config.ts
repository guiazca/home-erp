import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    // .itest.ts tests require TEST_DATABASE_URL (PostgreSQL real) and run only locally
    // See: apps/api/.env.integration for local setup
  },
});
