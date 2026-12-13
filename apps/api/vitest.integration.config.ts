import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { decoratorMetadata } from './vitest.decorator-transform';

/** Testes contra PostgreSQL real. Correm com `pnpm test:integration` e exigem TEST_DATABASE_URL. */
export default defineConfig({
  plugins: [decoratorMetadata(), tsconfigPaths()],
  test: {
    name: 'integration',
    globals: true,
    environment: 'node',
    // Helpers de decoradores (__metadata, __param, __decorate) para o transformador acima.
    setupFiles: ['test/integration/decorator-helpers.setup.ts'],
    include: ['test/integration/**/*.itest.ts'],
    // Uma base partilhada: ficheiros em série.
    fileParallelism: false,
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      reporter: ['text-summary', 'html', 'json', 'json-summary'],
      reportsDirectory: 'coverage/integration',
    },
  },
});
