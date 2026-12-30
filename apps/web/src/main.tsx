import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import './i18n';
import { App } from './App';
import './styles.css';
import { applyInitialTheme } from './theme/theme';
import { api } from './lib/api';
import { createQueryClient } from './lib/query-client';
import { listenForInstallPrompt } from './lib/install-prompt';
import { loadInstallation, type PublicInstance } from './lib/installation';
import { queryKeys } from './lib/query-keys';
import { installedAppReturn, webAppRoot } from './platform/modules/web-app';

/**
 * Dados do servidor vivem no TanStack Query. Não existe store global que
 * espelhe o modelo de domínio do backend — essa duplicação é uma fonte
 * permanente de divergência. Ver princípio 10 da arquitetura.
 */
const queryClient = createQueryClient({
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
});

/**
 * Router de dados (e não BrowserRouter) para o `useBlocker` proteger alterações
 * não guardadas (ADR-0044). As rotas continuam definidas em App.tsx.
 */
applyInitialTheme();
// Before the first render: the browser offers the installation once, early, and does not repeat it.
listenForInstallPrompt();

// An installed app has its own folder; every address inside it starts there.
const router = createBrowserRouter([{ path: '*', element: <App /> }], { basename: webAppRoot() });

const root = document.getElementById('root');
if (!root) throw new Error('Elemento #root não encontrado.');

/**
 * Lê o idioma da instalação uma vez, antes de desenhar (ADR-0048), com tempo limite
 * (ver loadInstallation). Sem resposta a tempo, desenha com o idioma por omissão; o ecrã
 * de entrada volta a pedir o estado.
 */
const back = installedAppReturn();
if (back) window.location.replace(back);
else
  void loadInstallation((signal) => api.get<PublicInstance>('/instance/public', signal)).then((pub) => {
    if (pub) queryClient.setQueryData(queryKeys.instancePublic.all, pub);

    createRoot(root).render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
  });
