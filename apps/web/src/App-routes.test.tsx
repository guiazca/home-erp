// @vitest-environment jsdom
/** The application's routing around the session: start page, maintenance, reset link, navigation badges. Synthetic data only. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { App } from './App';
import { mockApi } from './test-utils';
import type { Me } from './lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ME: Me = {
  id: 'u1',
  name: 'Utilizador Sintético',
  email: 'teste@exemplo.local',
  role: 'ADMIN',
  readOnly: false,
  household: { id: 'h1', name: 'Agregado Sintético', locale: 'pt-PT', baseCurrency: 'EUR' },
  preferences: { startPage: null, language: null },
} as unknown as Me;

const ACCOUNT = {
  id: 'a1',
  name: 'Conta Sintética',
  kind: 'ASSET',
  type: 'CHECKING',
  currency: 'EUR',
  country: 'PT',
  institutionName: null,
  balance: '10.00',
  openingBalance: '10.00',
  status: 'ACTIVE',
};

const signedIn = (extra: Record<string, unknown> = {}) =>
  mockApi({
    'GET /maintenance': { body: { active: false } },
    'GET /auth/me': { body: ME },
    'GET /finance/inbox/counts': { body: { open: 0, high: 0 } },
    'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: false } },
    'GET /instance/public': { body: { registrationOpen: false } },
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /people': { body: [] },
    ...extra,
  });

const openApp = (path = '/contas') => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};

describe('start page: a signed-in user lands on the page they chose', () => {
  it('moves from the root to the chosen start page', async () => {
    signedIn({
      'GET /auth/me': { body: { ...ME, preferences: { startPage: '/atencao', language: null } } },
      'GET /finance/inbox/counts': { body: { open: 0, high: 0 } },
    });
    openApp('/');

    await waitFor(() => expect(document.title).toBe('Precisa de atenção · Home ERP'));
  });
});

describe('maintenance: a restore in progress replaces the application', () => {
  it('says the restore is running, naming the phase the server reports', async () => {
    signedIn({ 'GET /maintenance': { body: { active: true, phase: 'a restaurar a base de dados' } } });
    openApp();

    expect(await screen.findByText('Em manutenção')).toBeTruthy();
    expect(screen.getByText(/a restaurar a base de dados/)).toBeTruthy();
  });

  it('says the phase is being checked when the server does not report one', async () => {
    signedIn({ 'GET /maintenance': { body: { active: true, phase: null } } });
    openApp();

    expect(await screen.findByText(/a verificar/)).toBeTruthy();
  });
});

describe('reset link: a password reset address opens the reset form', () => {
  it('shows the new-password form for a well-formed token in the address', async () => {
    signedIn();
    vi.stubGlobal('location', {
      ...window.location,
      pathname: '/',
      search: '',
      hash: '#recuperar=token-sintetico-com-vinte-chars',
      replace: vi.fn(),
      reload: vi.fn(),
    });
    const replace = vi.spyOn(window.history, 'replaceState');
    openApp('/');

    expect(await screen.findByLabelText('Nova palavra-passe')).toBeTruthy();
    // The token leaves the address bar and the history entry once it has been read (WEB-01-12).
    expect(replace).toHaveBeenCalledWith(null, '', '/');
  });
});

describe('navigation: the administrator sees the settings link and the attention count', () => {
  it('offers the settings page only to the instance administrator', async () => {
    signedIn({ 'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: true } } });
    openApp();

    expect(await screen.findByRole('link', { name: 'Configurações' })).toBeTruthy();
  });

  it('hides the settings link from a user who is not the instance administrator (WEB-01-09)', async () => {
    signedIn({ 'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: false } } });
    openApp();

    // Wait for the navigation to render, so the absence is not just "not loaded yet".
    expect(await screen.findByRole('link', { name: 'Transações' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Configurações' })).toBeNull();
  });

  it('marks the attention count as high when any item is high priority', async () => {
    signedIn({ 'GET /finance/inbox/counts': { body: { open: 3, high: 1 } } });
    openApp();

    const badge = await screen.findByLabelText('3 itens por rever');
    expect(badge.className).toContain('badge--negative');
    expect(badge.textContent).toBe('3');
  });

  it('marks the attention count as a warning when nothing is high priority', async () => {
    signedIn({ 'GET /finance/inbox/counts': { body: { open: 2, high: 0 } } });
    openApp();

    const badge = await screen.findByLabelText('2 itens por rever');
    expect(badge.className).toContain('badge--warning');
  });
});
