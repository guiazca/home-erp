// @vitest-environment jsdom
/** The application's routing around the session: start page, maintenance, reset link, navigation badges. Synthetic data only. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { App } from './App';
import { webAppRoot } from './platform/modules/web-app';
import { mockApi } from './test-utils';
import type { Me } from './lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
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
  // As main.tsx does: an installed app is the same routes under its own folder.
  const basename = webAppRoot(path);
  if (basename !== '/') window.history.replaceState(null, '', path);
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { basename, initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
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
    openApp('/');

    expect(await screen.findByRole('link', { name: 'Configurações' })).toBeTruthy();
  });

  it('hides the settings link from a user who is not the instance administrator (WEB-01-09)', async () => {
    signedIn({ 'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: false } } });
    openApp('/');

    // Wait for the navigation to render, so the absence is not just "not loaded yet".
    expect(await screen.findByRole('link', { name: 'O meu perfil' })).toBeTruthy();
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

describe('applications: the shell follows what is active on the instance (ADR-0060)', () => {
  const apps = (financeStatus: 'active' | 'disabled', canManage = false) => ({
    'GET /apps': {
      body: {
        canManage,
        apps: [
          { key: 'finance', status: financeStatus, dependsOn: [] },
          { key: 'price-tracking', status: 'active', dependsOn: [] },
        ],
      },
    },
  });
  const financeCalls = (calls: Array<{ path: string }>) => calls.filter((c) => c.path.startsWith('/finance/'));

  it('with Finance off, a Finance page says so, the menu has no Finance entries, and Finance is never asked', async () => {
    const calls = signedIn(apps('disabled'));
    openApp('/contas');

    expect(await screen.findByRole('heading', { name: 'Financeiro não está ativo' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Transações' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Todos os módulos' })).toBeTruthy();
    expect(financeCalls(calls)).toEqual([]);
  });

  it('with Finance off, a preferred Finance start page is not opened: the person stays on the home screen', async () => {
    const calls = signedIn({
      ...apps('disabled'),
      'GET /auth/me': { body: { ...ME, preferences: { startPage: '/atencao', language: null } } },
    });
    openApp('/');

    // The other application is there to enter; Finance has no square while it is off.
    expect(await screen.findByRole('link', { name: 'Seguidor de preços' })).toBeTruthy();
    expect(document.title).toBe('Início · Home ERP');
    expect(screen.queryByRole('link', { name: 'Financeiro' })).toBeNull();
    expect(financeCalls(calls)).toEqual([]);
  });

  it('with Finance on, the page and its menu are there as before', async () => {
    signedIn(apps('active'));
    openApp('/contas');

    expect(await screen.findByText('Conta Sintética')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Transações' })).toBeTruthy();
  });

  it('when the list of applications cannot be read, nothing is hidden: the server still decides', async () => {
    signedIn({ 'GET /apps': { status: 500, body: { title: 'erro' } } });
    openApp('/contas');

    expect(await screen.findByText('Conta Sintética')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Transações' })).toBeTruthy();
  });
});

describe('home screen: the person picks an application and sees only that one', () => {
  const apps = (canManage = false) => ({
    'GET /apps': {
      body: {
        canManage,
        apps: [
          { key: 'finance', status: 'active', dependsOn: [] },
          { key: 'price-tracking', status: 'active', dependsOn: [] },
        ],
      },
    },
  });

  it('opens on the home screen, with a way into each application and only the platform in the menu', async () => {
    const calls = signedIn(apps());
    openApp('/');

    expect((await screen.findByRole('link', { name: 'Financeiro' })).getAttribute('href')).toBe('/financeiro');
    expect(screen.getByRole('link', { name: 'Seguidor de preços' }).getAttribute('href')).toBe('/acompanhamento-precos');
    expect(document.title).toBe('Início · Home ERP');
    expect(screen.getByRole('link', { name: 'O meu perfil' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Transações' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Todos os módulos' })).toBeNull();
    // Nothing of Finance is asked before the person enters it.
    expect(calls.filter((c) => c.path.startsWith('/finance/'))).toEqual([]);
  });

  it('inside an application, the menu has only that application and the way back', async () => {
    signedIn(apps());
    openApp('/contas');

    expect(await screen.findByText('Conta Sintética')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Transações' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Todos os módulos' }).getAttribute('href')).toBe('/');
    expect(screen.queryByRole('link', { name: 'O meu perfil' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Família' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Seguidor de preços' })).toBeNull();
  });

  it('the Finance dashboard has its own address', async () => {
    signedIn(apps());
    openApp('/financeiro');

    expect((await screen.findByRole('link', { name: 'Dashboard' })).getAttribute('href')).toBe('/financeiro');
    expect(document.title).toBe('Dashboard · Home ERP');
  });

  it('a person who chose an application as their first screen goes straight into it', async () => {
    signedIn({ ...apps(), 'GET /auth/me': { body: { ...ME, preferences: { startPage: '/financeiro', language: null } } } });
    openApp('/');

    await waitFor(() => expect(document.title).toBe('Dashboard · Home ERP'));
  });

  it('only the instance administrator can switch applications off from the home screen', async () => {
    signedIn(apps(true));
    openApp('/');
    expect((await screen.findAllByRole('button', { name: 'Desativar' })).length).toBe(2);
    cleanup();

    signedIn(apps(false));
    openApp('/');
    await screen.findByRole('link', { name: 'Financeiro' });
    expect(screen.queryByRole('button', { name: 'Desativar' })).toBeNull();
  });

  it('the old applications address leads to the home screen', async () => {
    signedIn(apps());
    openApp('/modulos');

    expect(await screen.findByRole('link', { name: 'Financeiro' })).toBeTruthy();
  });
});

describe('installed as the app of a single module', () => {
  const apps = (videos: 'active' | 'disabled' = 'active') => ({
    'GET /apps': {
      body: {
        canManage: true,
        apps: [
          { key: 'finance', status: 'active', dependsOn: [] },
          { key: 'video-downloads', status: videos, dependsOn: [] },
        ],
      },
    },
    'GET /video-downloads/jobs': { body: [] },
  });

  it('opens straight on the module, whatever start page the person chose, with only its menu', async () => {
    const calls = signedIn({ ...apps(), 'GET /auth/me': { body: { ...ME, preferences: { startPage: '/financeiro', language: null } } } });
    const router = openApp('/app/videos/');

    await waitFor(() => expect(document.title).toBe('Descarregador de vídeos · Home ERP'));
    expect(router.state.location.pathname).toBe('/app/videos/videos');
    expect(screen.getAllByRole('navigation')[0]!.querySelectorAll('a')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Todos os módulos' })).toBeNull();
    expect(calls.filter((c) => c.path.startsWith('/finance/'))).toEqual([]);
  });

  it('does not open the page of another module', async () => {
    const calls = signedIn(apps());
    const router = openApp('/app/videos/contas');

    await waitFor(() => expect(router.state.location.pathname).toBe('/app/videos/videos'));
    expect(calls.filter((c) => c.path.startsWith('/finance/'))).toEqual([]);
  });

  it('keeps all the screens of a module that has many', async () => {
    signedIn(apps());
    openApp('/app/financeiro/contas');

    expect(await screen.findByText('Conta Sintética')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Transações' }).getAttribute('href')).toBe('/app/financeiro/transacoes');
  });

  it('the warranties open alone, without the rest of Finance', async () => {
    signedIn({ ...apps(), 'GET /finance/warranties': { body: { today: '2027-01-01', products: [] } } });
    const router = openApp('/app/garantias/contas');

    await waitFor(() => expect(router.state.location.pathname).toBe('/app/garantias/garantias'));
    expect(await screen.findByRole('heading', { name: 'Garantias', level: 1 })).toBeTruthy();
    expect([...screen.getAllByRole('navigation')[0]!.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Garantias']);
    expect(screen.queryByRole('link', { name: 'Transações' })).toBeNull();
  });

  it('says so when the module is switched off, with a way out to the whole Home ERP', async () => {
    signedIn(apps('disabled'));
    openApp('/app/videos/');

    expect(await screen.findByRole('heading', { name: 'Descarregador de vídeos não está ativo' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver os módulos' }).getAttribute('href')).toBe('/');
  });

  it('the whole app keeps the home screen and its own folder', async () => {
    signedIn(apps());
    openApp('/app/home-erp/');

    expect((await screen.findByRole('link', { name: 'Financeiro' })).getAttribute('href')).toBe('/app/home-erp/financeiro');
  });
});
