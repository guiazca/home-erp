// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { AppsPage } from './AppsPage';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

const HOMES = { finance: '/financeiro', 'price-tracking': '/acompanhamento-precos' };

const registry = (overrides: Record<string, unknown> = {}) => ({
  canManage: true,
  apps: [
    { key: 'finance', status: 'active', dependsOn: [] },
    { key: 'mail', status: 'disabled', dependsOn: [] },
    { key: 'price-tracking', status: 'available', dependsOn: ['finance'] },
  ],
  ...overrides,
});

const open = () => renderWithClient(<AppsPage homes={HOMES} />);
/** The card of an application in the management list. */
const row = async (name: string) => (await screen.findByRole('heading', { name })).closest('li') as HTMLElement;
const tiles = () => screen.queryAllByRole('link').filter((a) => a.className.includes('app-tile'));

describe('AppsPage: the home screen is a board of applications', () => {
  it('shows one square per application the person can enter, and a click goes straight in', async () => {
    mockApi({
      'GET /apps': {
        body: registry({
          canManage: false,
          apps: [
            { key: 'finance', status: 'active', dependsOn: [] },
            { key: 'price-tracking', status: 'active', dependsOn: [] },
          ],
        }),
      },
    });
    open();

    const finance = await screen.findByRole('link', { name: 'Financeiro' });
    expect(finance.getAttribute('href')).toBe('/financeiro');
    expect(screen.getByRole('link', { name: 'Seguidor de preços' }).getAttribute('href')).toBe('/acompanhamento-precos');
    expect(tiles()).toHaveLength(2);
  });

  it('draws the symbol of each application, hidden from assistive technology because the name says it', async () => {
    mockApi({ 'GET /apps': { body: registry({ canManage: false }) } });
    open();

    const symbol = (await screen.findByRole('link', { name: 'Financeiro' })).querySelector('svg');
    expect(symbol?.getAttribute('data-app')).toBe('finance');
    expect(symbol?.getAttribute('aria-hidden')).toBe('true');
  });

  it('gives an application without a drawing of its own the common symbol and its key as the name', async () => {
    mockApi({ 'GET /apps': { body: registry({ canManage: false, apps: [{ key: 'new-app', status: 'active', dependsOn: [] }] }) } });
    renderWithClient(<AppsPage homes={{ 'new-app': '/novo' }} />);

    const tile = await screen.findByRole('link', { name: 'new-app' });
    expect(tile.querySelector('svg')?.getAttribute('data-app')).toBe('fallback');
  });

  it('has no square for an application that is disabled, not installed, or has no screens', async () => {
    mockApi({
      'GET /apps': {
        body: registry({
          canManage: false,
          apps: [
            { key: 'finance', status: 'disabled', dependsOn: [] },
            { key: 'price-tracking', status: 'available', dependsOn: [] },
            { key: 'mail', status: 'active', dependsOn: [] },
          ],
        }),
      },
    });
    open();

    expect(await screen.findByText('Ainda não há módulos ativos. Peça ao administrador da instância para instalar um.')).toBeTruthy();
    expect(tiles()).toHaveLength(0);
  });

  it('shows nothing about managing applications to someone who may not', async () => {
    mockApi({ 'GET /apps': { body: registry({ canManage: false }) } });
    open();

    await screen.findByRole('link', { name: 'Financeiro' });
    expect(screen.queryByText('Gerir módulos')).toBeNull();
    for (const name of ['Instalar', 'Ativar', 'Desativar']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('tells the administrator where to install when nothing is active yet', async () => {
    mockApi({ 'GET /apps': { body: registry({ apps: [{ key: 'finance', status: 'available', dependsOn: [] }] }) } });
    open();

    expect(await screen.findByText('Ainda não há módulos ativos. Instale um em «Gerir módulos».')).toBeTruthy();
  });
});

describe('AppsPage: the instance administrator manages applications', () => {
  it('lists every application with its name and state, under «Gerir módulos»', async () => {
    mockApi({ 'GET /apps': { body: registry() } });
    open();

    expect(await screen.findByText('Gerir módulos')).toBeTruthy();
    expect(within(await row('Financeiro')).getByText('Ativo')).toBeTruthy();
    expect(within(await row('Central de e-mails')).getByText('Desativado')).toBeTruthy();
    expect(within(await row('Seguidor de preços')).getByText('Disponível')).toBeTruthy();
  });

  it('names the applications one depends on', async () => {
    mockApi({ 'GET /apps': { body: registry() } });
    open();

    expect(within(await row('Seguidor de preços')).getByText('Precisa de: Financeiro')).toBeTruthy();
  });

  it('says so when an active application has no screens in this release', async () => {
    mockApi({ 'GET /apps': { body: registry({ apps: [{ key: 'mail', status: 'active', dependsOn: [] }] }) } });
    open();

    expect(within(await row('Central de e-mails')).getByText('Este módulo ainda não tem ecrãs nesta versão.')).toBeTruthy();
  });

  it('installs an available application, and its square appears', async () => {
    const after = registry();
    after.apps[2] = { key: 'price-tracking', status: 'active', dependsOn: ['finance'] };
    const calls = mockApi({ 'GET /apps': { body: registry() }, 'POST /apps/price-tracking/install': { body: after } });
    open();

    fireEvent.click(within(await row('Seguidor de preços')).getByRole('button', { name: 'Instalar' }));

    expect(await screen.findByRole('link', { name: 'Seguidor de preços' })).toBeTruthy();
    expect(within(await row('Seguidor de preços')).getByText('Ativo')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/apps/price-tracking/install')).toBe(true);
  });

  it('switches a disabled application back on', async () => {
    const after = registry();
    after.apps[1] = { key: 'mail', status: 'active', dependsOn: [] };
    const calls = mockApi({ 'GET /apps': { body: registry() }, 'POST /apps/mail/install': { body: after } });
    open();

    fireEvent.click(within(await row('Central de e-mails')).getByRole('button', { name: 'Ativar' }));

    expect(await within(await row('Central de e-mails')).findByText('Ativo')).toBeTruthy();
    expect(calls.some((c) => c.path === '/apps/mail/install')).toBe(true);
  });

  it('asks before switching an application off, says the data is kept, and then its square is gone', async () => {
    const after = registry();
    after.apps[0] = { key: 'finance', status: 'disabled', dependsOn: [] };
    const calls = mockApi({ 'GET /apps': { body: registry() }, 'POST /apps/finance/deactivate': { body: after } });
    open();

    fireEvent.click(within(await row('Financeiro')).getByRole('button', { name: 'Desativar' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Os dados ficam guardados/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));

    expect(await within(await row('Financeiro')).findByText('Desativado')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Financeiro' })).toBeNull();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/apps/finance/deactivate')).toBe(true);
  });

  it('cancelling the question changes nothing', async () => {
    const calls = mockApi({ 'GET /apps': { body: registry() } });
    open();

    fireEvent.click(within(await row('Financeiro')).getByRole('button', { name: 'Desativar' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Voltar' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    expect(within(await row('Financeiro')).getByText('Ativo')).toBeTruthy();
  });

  it('shows the reason when the server refuses', async () => {
    mockApi({
      'GET /apps': { body: registry() },
      'POST /apps/price-tracking/install': {
        status: 409,
        body: { messageCode: 'APP_DEPENDENCY_NOT_ACTIVE', detail: 'Este módulo precisa de outros módulos ativos. Ative-os primeiro.' },
      },
    });
    open();

    fireEvent.click(within(await row('Seguidor de preços')).getByRole('button', { name: 'Instalar' }));

    expect(await screen.findByText(/precisa de outros módulos ativos/)).toBeTruthy();
    expect(within(await row('Seguidor de preços')).getByText('Disponível')).toBeTruthy();
  });
});
