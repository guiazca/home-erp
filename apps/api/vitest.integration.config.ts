import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

/** Testes contra PostgreSQL real. Correm com `pnpm test:integration` e exigem TEST_DATABASE_URL. */
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    environment: 'node',
    include: ['test/integration/**/*.itest.ts'],
    // Uma base partilhada: ficheiros em série.
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
