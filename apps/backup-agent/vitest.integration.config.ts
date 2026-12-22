import { defineConfig } from 'vitest/config';

// Integração: corre contra PostgreSQL real em Docker (ver *.itest.ts). Sequencial,
// porque cada teste arranca o seu próprio servidor.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.itest.ts'],
    fileParallelism: false,
  },
});
