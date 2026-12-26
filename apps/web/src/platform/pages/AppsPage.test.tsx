// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { AppsPage } from './AppsPage';
import { mockApi, renderWithClient } from '../../test-utils';

afterEach(() => cleanup());

const registry = (overrides: Record<string, unknown> = {}) => ({
  canManage: true,
  apps: [
    { key: 'finance', status: 'active', dependsOn: [] },
    { key: 'mail', status: 'disabled', dependsOn: [] },
    { key: 'price-tracking', status: 'available', dependsOn: ['finance'] },
  ],
  ...overrides,
});

const row = async (name: string) => (await screen.findByRole('heading', { name })).closest('li') as HTMLElement;

describe('AppsPage: what the instance has', () => {
  it('lists each application with its name and state', async () => {
    mockApi({ 'GET /apps': { body: registry() } });
    renderWithClient(<AppsPage />);

    expect(within(await row('Financeiro')).getByText('Ativo')).toBeTruthy();
    expect(within(await row('Central de e-mails')).getByText('Desativado')).toBeTruthy();
    expect(within(await row('Seguidor de preços')).getByText('Disponível')).toBeTruthy();
  });

  it('names the applications one depends on', async () => {
    mockApi({ 'GET /apps': { body: registry() } });
    renderWithClient(<AppsPage />);

    expect(within(await row('Seguidor de preços')).getByText('Precisa de: Financeiro')).toBeTruthy();
  });

  it('shows the key of an application that has no name in the catalog yet', async () => {
    mockApi({ 'GET /apps': { body: registry({ apps: [{ key: 'new-app', status: 'available', dependsOn: [] }] }) } });
    renderWithClient(<AppsPage />);

    expect(await screen.findByRole('heading', { name: 'new-app' })).toBeTruthy();
  });
});

describe('AppsPage: the instance administrator manages applications', () => {
  it('installs an available application', async () => {
    const after = registry();
    after.apps[2] = { key: 'price-tracking', status: 'active', dependsOn: ['finance'] };
    const calls = mockApi({ 'GET /apps': { body: registry() }, 'POST /apps/price-tracking/install': { body: after } });
    renderWithClient(<AppsPage />);

    fireEvent.click(within(await row('Seguidor de preços')).getByRole('button', { name: 'Instalar' }));

    expect(await within(await row('Seguidor de preços')).findByText('Ativo')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/apps/price-tracking/install')).toBe(true);
  });

  it('switches a disabled application back on', async () => {
    const after = registry();
    after.apps[1] = { key: 'mail', status: 'active', dependsOn: [] };
    const calls = mockApi({ 'GET /apps': { body: registry() }, 'POST /apps/mail/install': { body: after } });
    renderWithClient(<AppsPage />);

    fireEvent.click(within(await row('Central de e-mails')).getByRole('button', { name: 'Ativar' }));

    expect(await within(await row('Central de e-mails')).findByText('Ativo')).toBeTruthy();
    expect(calls.some((c) => c.path === '/apps/mail/install')).toBe(true);
  });

  it('asks before switching an application off, and says the data is kept', async () => {
    const after = registry();
    after.apps[0] = { key: 'finance', status: 'disabled', dependsOn: [] };
    const calls = mockApi({ 'GET /apps': { body: registry() }, 'POST /apps/finance/deactivate': { body: after } });
    renderWithClient(<AppsPage />);

    fireEvent.click(within(await row('Financeiro')).getByRole('button', { name: 'Desativar' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Os dados ficam guardados/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));

    expect(await within(await row('Financeiro')).findByText('Desativado')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST' && c.path === '/apps/finance/deactivate')).toBe(true);
  });

  it('cancelling the question changes nothing', async () => {
    const calls = mockApi({ 'GET /apps': { body: registry() } });
    renderWithClient(<AppsPage />);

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
    renderWithClient(<AppsPage />);

    fireEvent.click(within(await row('Seguidor de preços')).getByRole('button', { name: 'Instalar' }));

    expect(await screen.findByText(/precisa de outros módulos ativos/)).toBeTruthy();
    expect(within(await row('Seguidor de preços')).getByText('Disponível')).toBeTruthy();
  });
});

describe('AppsPage: everyone else only reads', () => {
  it('shows no buttons and says who may change it', async () => {
    mockApi({ 'GET /apps': { body: registry({ canManage: false }) } });
    renderWithClient(<AppsPage />);

    expect(await screen.findByText('Só o administrador da instância pode instalar ou desativar módulos.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Instalar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ativar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desativar' })).toBeNull();
  });
});
