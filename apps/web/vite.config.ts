import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
  build: { outDir: 'dist', sourcemap: true },
});
