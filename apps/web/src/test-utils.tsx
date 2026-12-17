import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import type { Me } from './lib/api';
import { PermissionProvider } from './lib/permissions';

/** Utilizador fictício para os testes de componentes. */
export const ME: Me = {
  user: { id: 'u1', email: 'teste@exemplo.local', displayName: 'Teste' },
  household: { id: 'h1', name: 'Casa Teste', baseCurrency: 'EUR', timezone: 'Europe/Lisbon', locale: 'pt-PT' },
  role: 'OWNER',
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
    vi.fn((url: string, init?: { method?: string; body?: string }) => {
      const method = init?.method ?? 'GET';
      const path = url.replace('/api/v1', '');
      const call: FetchCall = { method, path, body: init?.body ? JSON.parse(init.body) : undefined };
      calls.push(call);
      const route = routes[`${method} ${path}`];
      if (!route) return Promise.resolve(new Response(JSON.stringify({ title: `sem rota ${method} ${path}`, status: 404 }), { status: 404 }));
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

/** Renderiza com um QueryClient novo e sem repetições (falhas aparecem logo). */
/** `me` sets what the screen may offer (issue #152); by default, a member who can write. */
export function renderWithClient(ui: ReactElement, me: Me = ME) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PermissionProvider me={me}>{ui}</PermissionProvider>
    </QueryClientProvider>,
  );
}
