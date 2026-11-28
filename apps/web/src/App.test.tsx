// @vitest-environment jsdom
/** The session as the whole application sees it. Synthetic data only. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import type { Account } from './lib/api';
import { ME, mockApi } from './test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_NAME = 'Conta Sintética';
const account: Account = {
  id: 'a1', name: ACCOUNT_NAME, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', country: 'PT',
  institutionName: null, balance: '1234.56', openingBalance: '1234.56', status: 'ACTIVE',
};

const unauthorized = { status: 401, body: { type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Sessão inválida ou expirada.' } };

type Reply = { status?: number; body?: unknown };

/** A signed-in server. Tests change `routes` to change what it answers next. */
function signedIn(extra: Record<string, Reply | (() => Reply)> = {}) {
  const routes: Record<string, Reply | (() => Reply)> = {
    'GET /maintenance': { body: { active: false } },
    'GET /auth/me': { body: ME },
    'GET /inbox/counts': { body: { open: 0, high: 0 } },
    'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: false } },
    'GET /instance/public': { body: { registrationOpen: false } },
    'GET /accounts': { body: [account] },
    'GET /people': { body: [] },
    'POST /auth/logout': { status: 204 },
    ...extra,
  };
  return { routes, calls: mockApi(routes) };
}

function openApp(path = '/contas') {
  // Cached data stays fresh, as in the application: nothing is dropped by refetching.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

/** Everything still held in the query cache, as text. */
const cached = (client: QueryClient) => JSON.stringify(client.getQueryCache().getAll().map((q) => q.state.data ?? null));

const loginShown = () => screen.findByLabelText('Palavra-passe');
const signOut = () => fireEvent.click(screen.getByRole('button', { name: 'Terminar sessão' }));

describe('signing out (QA-001 UI-001)', () => {
  it('calls the API, returns to the login screen and keeps nothing of the session', async () => {
    const { routes, calls } = signedIn();
    const client = openApp();
    expect(await screen.findByText(ACCOUNT_NAME)).toBeTruthy();
    expect(cached(client)).toContain(ACCOUNT_NAME);

    routes['GET /auth/me'] = unauthorized;
    signOut();

    expect(await loginShown()).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/auth/logout')).toHaveLength(1);
    expect(screen.queryByText(ACCOUNT_NAME)).toBeNull();
    expect(screen.queryByText(ME.household.name)).toBeNull();
    expect(cached(client)).not.toContain(ACCOUNT_NAME);
    expect(cached(client)).not.toContain(ME.user.email);
  });

  it('is offered to a read-only user too', async () => {
    signedIn({ 'GET /auth/me': { body: { ...ME, role: 'VIEWER', readOnly: true } } });
    openApp();
    expect(await screen.findByRole('button', { name: 'Terminar sessão' })).toBeTruthy();
  });

  it('never pretends to have signed out when the server did not confirm it', async () => {
    const { routes } = signedIn({ 'POST /auth/logout': { status: 500, body: { type: 'about:blank', title: 'Erro', status: 500 } } });
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    for (const failure of ['server error', 'network cut'] as const) {
      if (failure === 'network cut') {
        routes['POST /auth/logout'] = () => {
          throw new TypeError('Failed to fetch');
        };
      }
      signOut();
      expect((await screen.findByRole('alert')).textContent, failure).toContain('A sessão continua aberta');
      await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Terminar sessão' }).disabled).toBe(false));
      expect(screen.queryByLabelText('Palavra-passe'), failure).toBeNull();
      expect(screen.getByText(ACCOUNT_NAME), failure).toBeTruthy();
    }
  });

  it('goes to the login screen when the session had already ended', async () => {
    const { routes } = signedIn();
    const client = openApp();
    await screen.findByText(ACCOUNT_NAME);

    routes['GET /auth/me'] = unauthorized;
    routes['POST /auth/logout'] = unauthorized;
    signOut();

    expect(await loginShown()).toBeTruthy();
    expect(cached(client)).not.toContain(ACCOUNT_NAME);
  });
});
