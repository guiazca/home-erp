import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import './i18n';
import { App } from './App';
import './styles.css';
import { applyInitialTheme } from './theme/theme';

/**
 * Dados do servidor vivem no TanStack Query. Não existe store global que
 * espelhe o modelo de domínio do backend — essa duplicação é uma fonte
 * permanente de divergência. Ver princípio 10 da arquitetura.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        // Não insistir em 401/403/404 — não vão melhorar com repetição.
        const status = (error as { status?: number })?.status;
        if (status && status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Router de dados (e não BrowserRouter) para o `useBlocker` proteger alterações
 * não guardadas (ADR-0044). As rotas continuam definidas em App.tsx.
 */
applyInitialTheme();

const router = createBrowserRouter([{ path: '*', element: <App /> }]);

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado.');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
