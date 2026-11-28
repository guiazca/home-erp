// @vitest-environment jsdom
/** The session as the whole application sees it. Synthetic data only. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { api, type Account } from './lib/api';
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

describe('a session that ended on the server (QA-001 UI-005)', () => {
  /** Revoked or expired: from now on every private route answers 401. */
  const endOnServer = (routes: Record<string, Reply | (() => Reply)>) => {
    for (const key of Object.keys(routes)) {
      if (!key.endsWith('/maintenance') && !key.endsWith('/instance/public')) routes[key] = unauthorized;
    }
  };

  async function expectNothingLeft(client: QueryClient) {
    expect(await loginShown()).toBeTruthy();
    expect(screen.queryByText(ACCOUNT_NAME)).toBeNull();
    expect(screen.queryByText(ME.household.name)).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(cached(client)).not.toContain(ACCOUNT_NAME);
    expect(cached(client)).not.toContain(ME.user.email);
  }

  it('leads to the login screen at the next request, and cached data goes', async () => {
    const { routes } = signedIn({ 'GET /transactions?limit=100': { body: [] } });
    const client = openApp();
    await screen.findByText(ACCOUNT_NAME);

    endOnServer(routes);
    // Another screen asks the server; the accounts are still fresh in the cache.
    fireEvent.click(screen.getByRole('link', { name: 'Transações' }));

    await expectNothingLeft(client);
  });

  it('is noticed on a write too', async () => {
    const { routes } = signedIn();
    const client = openApp();
    await screen.findByText(ACCOUNT_NAME);

    endOnServer(routes);
    routes['POST /accounts'] = unauthorized;
    await expect(api.post('/accounts', {})).rejects.toMatchObject({ status: 401 });

    await expectNothingLeft(client);
  });

  it('is noticed when the 401 is not JSON, as from a proxy', async () => {
    signedIn();
    const client = openApp();
    await screen.findByText(ACCOUNT_NAME);

    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('<html><body>401</body></html>', { status: 401 }))));
    await expect(api.get('/accounts')).rejects.toThrow();

    await expectNothingLeft(client);
  });

  it('does not show the previous data to whoever signs in next', async () => {
    const { routes } = signedIn();
    const working = { ...routes };
    openApp();
    await screen.findByText(ACCOUNT_NAME);
    endOnServer(routes);
    await expect(api.get('/accounts')).rejects.toMatchObject({ status: 401 });
    await loginShown();

    const other = { ...ME, user: { id: 'u2', email: 'outra@exemplo.local', displayName: 'Outra' }, household: { ...ME.household, id: 'h2', name: 'Outra Casa' } };
    Object.assign(routes, working, {
      'POST /auth/login': { body: other },
      'GET /auth/me': { body: other },
      'GET /accounts': { body: [{ ...account, id: 'a2', name: 'Conta da outra casa' }] },
    });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'outra@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'dummy-palavra-passe' } });
    // Watches every change of the page, so that a flash of old data counts too.
    let flashed = false;
    const watch = new MutationObserver(() => {
      flashed ||= document.body.textContent.includes(ACCOUNT_NAME);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('Conta da outra casa')).toBeTruthy();
    watch.disconnect();
    expect(flashed).toBe(false);
  });

  it('keeps the user signed in when the server only refuses the action (403)', async () => {
    signedIn({ 'POST /accounts': { status: 403, body: { type: 'about:blank', title: 'Forbidden', status: 403, detail: 'O seu acesso é só de leitura.' } } });
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    await expect(api.post('/accounts', {})).rejects.toMatchObject({ status: 403 });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText(ACCOUNT_NAME)).toBeTruthy();
    expect(screen.queryByLabelText('Palavra-passe')).toBeNull();
  });

  it('leaves the login form alone when the password is wrong', async () => {
    const { calls } = signedIn({
      'GET /auth/me': unauthorized,
      'POST /auth/login': { status: 401, body: { type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Credenciais inválidas.' } },
    });
    openApp('/');
    await loginShown();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'teste@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'dummy-errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Credenciais inválidas.');
    expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('teste@exemplo.local');
    // Nothing of the login screen is thrown away and asked for again, and there is
    // no loop: each of these is asked once, also after the form renders again.
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'dummy-outra' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const path of ['/auth/me', '/instance/public']) expect(calls.filter((c) => c.path === path), path).toHaveLength(1);
  });
});

describe('what a signed-out browser may still show', () => {
  // Chrome restores a whole page from its back/forward cache, data included, when
  // the person goes back to a page that was loaded before the current one.
  it('a page brought back by the Back button is loaded again from the server', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, search: '', hash: '', reload });
    signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    expect(reload).not.toHaveBeenCalled();
    expect(document.documentElement.style.visibility).toBe('');
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(reload).toHaveBeenCalledTimes(1);
    // The old page stays on screen until the server answers the reload.
    expect(document.documentElement.style.visibility).toBe('hidden');
    document.documentElement.style.visibility = '';
  });

  // Requests of the old session, and ones sent while nobody was signed in, can all
  // be answered after the next sign-in.
  it('late 401s of requests sent before the new sign-in do not end it', async () => {
    const { routes } = signedIn({ 'POST /auth/login': { body: ME } });
    // Everything asked of /accounts before the new sign-in stays on its way.
    const held: Array<() => void> = [];
    let holding = true;
    const server = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (holding && url.endsWith('/accounts')) {
        return new Promise<Response>((resolve) => {
          held.push(() => resolve(new Response(JSON.stringify(unauthorized.body), { status: 401 })));
        });
      }
      return server(url, init);
    });
    openApp();
    await screen.findByRole('button', { name: 'Terminar sessão' });
    await waitFor(() => expect(held.length).toBeGreaterThan(0));

    routes['GET /auth/me'] = unauthorized;
    signOut();
    await loginShown();
    // In a real browser the page still on screen asked again after the session had
    // ended (seen by QA); jsdom does not, so that request is made here.
    const before = held.length;
    void api.get('/accounts').catch(() => undefined);
    expect(held.length).toBe(before + 1);
    holding = false;
    routes['GET /auth/me'] = { body: ME };
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'teste@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'dummy-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    await screen.findByRole('button', { name: 'Terminar sessão' });

    for (const answer of held) answer();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByRole('button', { name: 'Terminar sessão' })).toBeTruthy();
    expect(screen.queryByLabelText('Palavra-passe')).toBeNull();
  });

  it('a session revoked right after signing in is still noticed', async () => {
    const { routes, calls } = signedIn({ 'GET /auth/me': unauthorized, 'POST /auth/login': { body: ME } });
    openApp('/contas');
    await loginShown();
    routes['GET /auth/me'] = { body: ME };
    routes['GET /accounts'] = unauthorized;
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'teste@exemplo.local' } });
    fireEvent.change(screen.getByLabelText('Palavra-passe'), { target: { value: 'dummy-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    // Signed in: the page behind the login asks for its data, and is refused.
    await waitFor(() => expect(calls.some((c) => c.path === '/accounts')).toBe(true));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Terminar sessão' })).toBeNull());
    expect(await loginShown()).toBeTruthy();
  });
});
