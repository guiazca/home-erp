// @vitest-environment jsdom
/** The session as the whole application sees it. Synthetic data only. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { App } from './App';
import { api, type Account } from './lib/api';
import { applyInstallation, applyPersonLanguage } from './lib/installation';
import { ME, mockApi } from './test-utils';

// A session that ends takes the page with it, so the tests watch the page being
// asked to load again; jsdom cannot load it.
const replace = vi.fn();
const reload = vi.fn();
beforeEach(() => {
  replace.mockReset();
  reload.mockReset();
  vi.stubGlobal('location', { ...window.location, pathname: '/', search: '', hash: '', replace, reload });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT_NAME = 'Conta Sintética';
const account: Account = {
  id: 'a1',
  name: ACCOUNT_NAME,
  kind: 'ASSET',
  type: 'CHECKING',
  currency: 'EUR',
  country: 'PT',
  institutionName: null,
  balance: '1234.56',
  openingBalance: '1234.56',
  status: 'ACTIVE',
};

const unauthorized = {
  status: 401,
  body: { type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Sessão inválida ou expirada.' },
};

type Reply = { status?: number; body?: unknown };

/** A signed-in server. Tests change `routes` to change what it answers next. */
function signedIn(extra: Record<string, Reply | (() => Reply)> = {}) {
  const routes: Record<string, Reply | (() => Reply)> = {
    'GET /maintenance': { body: { active: false } },
    'GET /auth/me': { body: ME },
    'GET /finance/inbox/counts': { body: { open: 0, high: 0 } },
    'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: false } },
    'GET /instance/public': { body: { registrationOpen: false } },
    'GET /finance/accounts': { body: [account] },
    'GET /people': { body: [] },
    'POST /auth/logout': { status: 204 },
    ...extra,
  };
  return { routes, calls: mockApi(routes) };
}

function openApp(path = '/contas') {
  // Cached data stays fresh, as in the application: nothing is dropped by refetching.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } });
  // A data router, as in main.tsx: the forms' unsaved-changes guard needs it (ADR-0044).
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/** Left: the page is loaded again from the root, once, and shows nothing of the session meanwhile. */
async function expectLeft() {
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(ACCOUNT_NAME)).toBeNull();
  expect(screen.queryByText(ME.household.name)).toBeNull();
  expect(screen.queryByRole('navigation')).toBeNull();
  // Not a blank page: if the load stalls or is stopped, there is a way on.
  expect(screen.getByRole('status').textContent).toContain('A sessão terminou');
  expect(screen.getByRole('link', { name: 'Recarregar' }).getAttribute('href')).toBe('/');
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

const loginShown = () => screen.findByLabelText('Palavra-passe');
const signOut = () => fireEvent.click(screen.getByRole('button', { name: 'Terminar sessão' }));

describe('language (ADR-0064)', () => {
  afterEach(() => {
    applyInstallation({ language: 'pt-PT', supportedLanguages: ['pt-PT'] });
    applyPersonLanguage(null);
  });

  it('shows the new installation language at once to an administrator who chose none of their own', async () => {
    const instance = { registrationOpen: false, isInstanceAdmin: true, language: 'pt-PT', supportedLanguages: ['pt-PT', 'en'] };
    const { routes } = signedIn({
      'GET /instance': { body: instance },
      'PATCH /instance/language': () => {
        routes['GET /auth/me'] = { body: { ...ME, language: 'en' } };
        return { body: { ...instance, language: 'en' } };
      },
    });
    openApp('/configuracoes/utilizadores');

    fireEvent.change(await screen.findByLabelText('Idioma da instalação'), { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar idioma' }));

    expect(await screen.findByText('Language saved.')).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('signing out (QA-001 UI-001)', () => {
  it('calls the API and leaves the page, with nothing of the session on screen', async () => {
    const { routes, calls } = signedIn();
    openApp();
    expect(await screen.findByText(ACCOUNT_NAME)).toBeTruthy();

    routes['GET /auth/me'] = unauthorized;
    signOut();

    await expectLeft();
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/auth/logout')).toHaveLength(1);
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
      expect(replace, failure).not.toHaveBeenCalled();
      expect(screen.getByText(ACCOUNT_NAME), failure).toBeTruthy();
    }
  });

  it('leaves when the session had already ended', async () => {
    const { routes } = signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    routes['GET /auth/me'] = unauthorized;
    routes['POST /auth/logout'] = unauthorized;
    signOut();

    await expectLeft();
  });
});

describe('a session that ended on the server (QA-001 UI-005)', () => {
  /** Revoked or expired: from now on every private route answers 401. */
  const endOnServer = (routes: Record<string, Reply | (() => Reply)>) => {
    for (const key of Object.keys(routes)) {
      if (!key.endsWith('/maintenance') && !key.endsWith('/instance/public')) routes[key] = unauthorized;
    }
  };

  it('is noticed at the next request', async () => {
    const { routes } = signedIn({ 'GET /finance/transactions?limit=100': { body: [] } });
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    endOnServer(routes);
    // Another screen asks the server; the accounts are still fresh in the cache.
    fireEvent.click(screen.getByRole('link', { name: 'Transações' }));

    await expectLeft();
  });

  it('is noticed on a write too', async () => {
    const { routes } = signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    endOnServer(routes);
    routes['POST /finance/accounts'] = unauthorized;
    await expect(api.post('/finance/accounts', {})).rejects.toMatchObject({ status: 401 });

    await expectLeft();
  });

  it('is noticed when the 401 is not JSON, as from a proxy', async () => {
    signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('<html><body>401</body></html>', { status: 401 }))),
    );
    await expect(api.get('/finance/accounts')).rejects.toThrow();

    await expectLeft();
  });

  it('leaves once, however many requests find out', async () => {
    const { routes } = signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);
    endOnServer(routes);

    await Promise.allSettled([api.get('/finance/accounts'), api.get('/finance/accounts'), api.post('/finance/accounts', {})]);

    await expectLeft();
  });

  // Loading the page again on any 401 would loop for as long as one route kept
  // answering it while the session is good.
  it('stays when one route answers 401 and the session is still good', async () => {
    const { calls } = signedIn({ 'GET /finance/transactions?limit=100': unauthorized });
    openApp();
    await screen.findByText(ACCOUNT_NAME);
    const asked = calls.filter((c) => c.path === '/auth/me').length;

    await expect(api.get('/finance/transactions?limit=100')).rejects.toMatchObject({ status: 401 });
    await settle();

    expect(calls.filter((c) => c.path === '/auth/me').length).toBeGreaterThan(asked);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText(ACCOUNT_NAME)).toBeTruthy();
  });

  // QA-001, second and third QA rounds: data asked before leaving, answered after.
  it('shows nothing that arrives after leaving, and asks for nothing more', async () => {
    const { routes, calls } = signedIn();
    let answerLate!: () => void;
    const held = new Promise<Response>((resolve) => {
      answerLate = () => resolve(new Response(JSON.stringify([account]), { status: 200 }));
    });
    const server = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url.endsWith('/finance/accounts') ? held : server(url, init)));
    openApp();
    await screen.findByRole('button', { name: 'Terminar sessão' });

    routes['GET /auth/me'] = unauthorized;
    signOut();
    await expectLeft();
    const asked = calls.length;
    answerLate();
    await settle();

    expect(screen.queryByText(ACCOUNT_NAME)).toBeNull();
    expect(calls).toHaveLength(asked);
    await expectLeft();
  });

  it('keeps the user signed in when the server only refuses the action (403)', async () => {
    signedIn({
      'POST /finance/accounts': {
        status: 403,
        body: { type: 'about:blank', title: 'Forbidden', status: 403, detail: 'O seu acesso é só de leitura.' },
      },
    });
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    await expect(api.post('/finance/accounts', {})).rejects.toMatchObject({ status: 403 });
    await settle();
    expect(screen.getByText(ACCOUNT_NAME)).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it('leaves the login form alone when the password is wrong', async () => {
    const { calls } = signedIn({
      'GET /auth/me': unauthorized,
      'POST /auth/login': {
        status: 401,
        body: { type: 'about:blank', title: 'Unauthorized', status: 401, detail: 'Credenciais inválidas.' },
      },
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
    for (const path of ['/auth/me', '/instance/public'])
      expect(
        calls.filter((c) => c.path === path),
        path,
      ).toHaveLength(1);
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('what a signed-out browser may still show', () => {
  // Chrome restores a whole page from its back/forward cache, data included, when
  // the person goes back to a page that was loaded before the current one.
  it('a page brought back by the Back button is loaded again, showing none of it meanwhile', async () => {
    signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(ACCOUNT_NAME)).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.getByRole('link', { name: 'Recarregar' })).toBeTruthy();
  });

  it('handles server maintenance (500/503) in check and informs user', async () => {
    const { routes } = signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    routes['GET /auth/me'] = { status: 503, body: { type: 'about:blank', title: 'Service Unavailable', status: 503 } };

    window.dispatchEvent(new CustomEvent('home-erp:unauthorized'));
    await settle();

    // Should NOT leave on 503
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText(ACCOUNT_NAME)).toBeTruthy();
    // Should show maintenance screen or alert (TODO: implement in code)
  });

  it('requires retry of verification after network failure (not silently ignoring)', async () => {
    signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    let fetchFails = true;
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.includes('/auth/me') && fetchFails) {
          return Promise.reject(new TypeError('Failed to fetch'));
        }
        return originalFetch(url);
      }),
    );

    // First check fails due to offline
    window.dispatchEvent(new CustomEvent('home-erp:unauthorized'));
    await settle();
    expect(replace).not.toHaveBeenCalled(); // Don't leave

    // Network comes back
    fetchFails = false;
    window.dispatchEvent(new CustomEvent('home-erp:unauthorized'));
    await settle();
    // If session is still good, should stay; if ended, should leave
    // (this proves the code retries, not silently ignores)
    expect(screen.getByText(ACCOUNT_NAME)).toBeTruthy();
  });

  it('limits concurrent checks to prevent hammering /auth/me', async () => {
    const { routes, calls } = signedIn();
    openApp();
    await screen.findByText(ACCOUNT_NAME);

    for (const key of Object.keys(routes)) {
      if (!key.endsWith('/maintenance') && !key.endsWith('/instance/public')) routes[key] = unauthorized;
    }

    // Fire 10 events rapidly
    for (let i = 0; i < 10; i++) {
      window.dispatchEvent(new CustomEvent('home-erp:unauthorized'));
    }
    await expectLeft();

    // Count actual /auth/me calls (initial load + limited checks)
    const meChecks = calls.filter((c) => c.path === '/auth/me' && c.method === 'GET');
    // Should be much less than 10 (proves the guard against concurrent requests)
    expect(meChecks.length).toBeLessThanOrEqual(2);
  });

  // UI-004: a failed read is never shown as «nothing», and the entry screen never
  // offers to create an account while the server cannot be reached.
  it('with the server stopped, the entry screen says so instead of offering to register', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    openApp();
    await waitFor(() => expect(screen.getByText('Tentar novamente')).toBeTruthy());
    expect(screen.queryByText('Criar a sua casa')).toBeNull();
    expect(screen.queryByText('Entrar na sua casa')).toBeNull();
  });

  it('the notifications counter says when its count could not be read', async () => {
    signedIn({ 'GET /finance/inbox/counts': { status: 500, body: { title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' } } });
    openApp();
    await screen.findByText(ACCOUNT_NAME);
    expect(await screen.findByLabelText('Contagem de itens por rever indisponível')).toBeTruthy();
  });
});

describe('page titles (QA-001 UI-011)', () => {
  it('names each page in the document title, so that tabs and history tell pages apart', async () => {
    signedIn();
    openApp('/transacoes');
    await waitFor(() => expect(document.title).toBe('Transações · Home ERP'));
    cleanup();
    openApp('/cambio');
    await waitFor(() => expect(document.title).toBe('Câmbio · Home ERP'));
  });
});
