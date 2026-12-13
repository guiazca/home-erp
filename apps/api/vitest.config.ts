import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    name: 'unit',
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    // .itest.ts tests require TEST_DATABASE_URL (PostgreSQL real) and run only locally
    // See: apps/api/.env.integration for local setup
    coverage: {
      provider: 'v8',
      // Todo o código de produção entra, incluindo ficheiros sem testes (all: true).
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      reporter: ['text-summary', 'html', 'json', 'json-summary'],
      reportsDirectory: 'coverage/unit',
    },
  },
});
