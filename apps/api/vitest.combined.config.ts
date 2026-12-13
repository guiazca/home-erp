import { defineConfig } from 'vitest/config';

/**
 * Unitários e de integração numa só execução, para uma cobertura combinada do backend.
 * Exige TEST_DATABASE_URL (ver INTEGRATION_TESTS.md).
 * Correr com --no-file-parallelism (já no script): o teste de reconexão termina todas as
 * ligações da base e o estado de administrador é partilhado; em paralelo os ficheiros colidem.
 */
export default defineConfig({
  test: {
    projects: ['vitest.config.ts', 'vitest.integration.config.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts'],
      reporter: ['text-summary', 'html', 'json', 'json-summary'],
      reportsDirectory: 'coverage/combined',
    },
  },
});
