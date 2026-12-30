/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { webAppsPlugin } from './web-apps-plugin.ts';

export default defineConfig({
  plugins: [react(), webAppsPlugin()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    host: '127.0.0.1',
    proxy: {
      // O proxy evita CORS e permite que o cookie de sessão seja same-origin
      // em desenvolvimento.
      '/api': {
        target: process.env.VITE_API_URL ?? 'http://127.0.0.1:3333',
        changeOrigin: false,
      },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
  test: {
    setupFiles: ['src/test-setup.ts'],
    // Playwright specs live in e2e/ and run with `pnpm e2e`, not under Vitest.
    exclude: ['e2e/**', '**/node_modules/**', '**/dist/**'],
    coverage: {
      provider: 'v8',
      // Todo o código de produção entra, incluindo ficheiros sem testes: o âmbito é dado por `include`.
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test-utils.tsx'],
      reporter: ['text-summary', 'html', 'json', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
});
