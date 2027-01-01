import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { vi } from 'vitest';
import type { Me } from './lib/api';

/** Utilizador fictício para os testes de componentes. */
export const ME: Me = {
  user: { id: 'u1', email: 'teste@exemplo.local', displayName: 'Teste' },
  household: { id: 'h1', name: 'Casa Teste', baseCurrency: 'EUR', timezone: 'Europe/Lisbon', locale: 'pt-PT' },
  role: 'OWNER',
  language: 'pt-PT',
};

export interface FetchCall {
  method: string;
  path: string;
  body: unknown;
}

/**
 * Substitui o `fetch` global por um servidor falso. `routes` mapeia
 * «MÉTODO /caminho» para a resposta (`status` + `body`). Devolve as chamadas
 * feitas, para os testes verificarem o que o ecrã enviou.
 */
type Answer = { status?: number; body?: unknown };

export function mockApi(routes: Record<string, Answer | ((call: FetchCall) => Answer | Promise<Answer>)>) {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: { method?: string; body?: string | File }) => {
      const method = init?.method ?? 'GET';
      const path = url.replace('/api/v1', '');
      const call: FetchCall = { method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body };
      calls.push(call);
      // A route without a query string also answers the same path with one, such as a page of a list.
      const route = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`];
      if (!route)
        return Promise.resolve(new Response(JSON.stringify({ title: `sem rota ${method} ${path}`, status: 404 }), { status: 404 }));
      // A route may answer later (a promise), for a test that must act while a request is pending.
      return Promise.resolve(typeof route === 'function' ? route(call) : route).then(({ status = 200, body = null }) => {
        const text = body === null ? '' : JSON.stringify(body);
        // A 204 cannot carry a body, not even an empty one.
        return new Response(status === 204 ? null : text, { status });
      });
    }),
  );
  return calls;
}

/**
 * Renderiza com um QueryClient novo, sem repetições (falhas aparecem logo) e dentro de um
 * router de dados (createMemoryRouter). Os formulários usam useBlocker (ADR-0044), que só
 * funciona com router de dados. Não aninhar outro router dentro de `ui`.
 */
export function renderWithClient(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: ui }]);
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/** Mesmo que renderWithClient; mantido para os testes que já o usam. */
export const renderWithDataRouter = renderWithClient;

/**
 * Embrulha um elemento num router de dados, para `render` e `rerender` diretos (sem
 * QueryClient). Cada chamada cria um router novo, por isso um rerender remonta a árvore.
 */
export function withDataRouter(ui: ReactElement) {
  return <RouterProvider router={createMemoryRouter([{ path: '*', element: ui }])} />;
}
