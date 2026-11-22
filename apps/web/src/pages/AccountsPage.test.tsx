// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import type { Account } from '../lib/api';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const account = (over: Partial<Account>): Account => ({
  id: 'a1',
  name: 'Conta Ficticia',
  kind: 'ASSET',
  type: 'CHECKING',
  currency: 'EUR',
  country: 'PT',
  institutionName: null,
  balance: '1234.50',
  status: 'ACTIVE',
  ...over,
});

describe('AccountsPage', () => {
  it('lists accounts with formatted balances and offers archive or reactivate by status', async () => {
    mockApi({ 'GET /accounts': { body: [account({}), account({ id: 'a2', name: 'Conta Antiga', status: 'ARCHIVED', balance: '-5.00' })] } });
    renderWithClient(<AccountsPage me={ME} />);

    const active = (await screen.findByText('Conta Ficticia')).closest('tr')!;
    expect(within(active).getByRole('button', { name: 'Arquivar' })).toBeTruthy();
    expect(active.textContent).toContain('1234,50');

    const archived = screen.getByText('Conta Antiga').closest('tr')!;
    expect(within(archived).getByText('Arquivada')).toBeTruthy();
    expect(within(archived).getByRole('button', { name: 'Reativar' })).toBeTruthy();
    expect(archived.querySelector('.negative')).not.toBeNull();
  });

  it('does not archive when the user declines the confirmation', async () => {
    const calls = mockApi({ 'GET /accounts': { body: [account({})] } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(calls.some((c) => c.path.endsWith('/archive'))).toBe(false);
  });

  it('archives after confirmation', async () => {
    const calls = mockApi({ 'GET /accounts': { body: [account({})] }, 'POST /accounts/a1/archive': { status: 201, body: { id: 'a1', status: 'ARCHIVED' } } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/accounts/a1/archive')).toBe(true));
  });

  it('shows the server error when archiving fails', async () => {
    mockApi({
      'GET /accounts': { body: [account({})] },
      'POST /accounts/a1/archive': { status: 409, body: { type: 'x', title: 'Conflito', status: 409, detail: 'A conta foi alterada entretanto.' } },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('A conta foi alterada entretanto.');
  });

  it('creates an account sending a decimal point even when typed with a comma, and labels every field', async () => {
    const calls = mockApi({ 'GET /accounts': { body: [account({})] }, 'POST /accounts': { status: 201, body: { id: 'n1' } } });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Nova Ficticia' } });
    fireEvent.change(screen.getByLabelText('Saldo inicial'), { target: { value: '10,50' } });
    expect(screen.getByLabelText('Tipo')).toBeTruthy();
    expect(screen.getByLabelText('Moeda')).toBeTruthy();
    expect(screen.getByLabelText('País')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/accounts')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/accounts')!.body as Record<string, unknown>;
    expect(body.name).toBe('Nova Ficticia');
    expect(body.openingBalance).toBe('10.50');
    expect(typeof body.openingBalance).toBe('string');
  });

  it('shows an empty state when there are no accounts', async () => {
    mockApi({ 'GET /accounts': { body: [] } });
    renderWithClient(<AccountsPage me={ME} />);
    expect(await screen.findByText('Ainda não há contas.')).toBeTruthy();
  });
});
