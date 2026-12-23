// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import type { Account } from '../../../lib/api';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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

const ana = {
  id: 'pe1',
  displayName: 'Ana Sintética',
  relationship: null,
  isActive: true,
  hasLogin: false,
  isMe: false,
  role: null,
  heldAccounts: 0,
  contracts: 0,
};

describe('accounts: creating one', () => {
  it('leaves the country out when it is cleared', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [account({})] },
      'POST /finance/accounts': { status: 201, body: { id: 'n1' } },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Nova Ficticia' } });
    fireEvent.change(screen.getByLabelText('País'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/accounts')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/accounts')!.body).not.toHaveProperty('country');
  });

  it('shows the server reason when the account is refused, and keeps the form open', async () => {
    mockApi({
      'GET /finance/accounts': { body: [account({})] },
      'POST /finance/accounts': {
        status: 422,
        body: { type: 'x', title: 'Dados inválidos', status: 422, detail: 'Nome já usado fictício.' },
      },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Conta Ficticia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    expect(await screen.findByText('Nome já usado fictício.')).toBeTruthy();
    expect(screen.getByLabelText('Nome')).toBeTruthy();
  });
});

describe('accounts: the list shows a negative balance as negative', () => {
  it('marks a negative balance cell', async () => {
    mockApi({ 'GET /finance/accounts': { body: [account({ id: 'a1', name: 'Cartão Fictício', balance: '-42.00' })] } });
    const { container } = renderWithClient(<AccountsPage me={ME} />);

    await screen.findByText('Cartão Fictício');
    expect(container.querySelector('td.num.negative')).not.toBeNull();
  });
});

describe('accounts: reactivating asks first, like archiving', () => {
  it('asks to reactivate an archived account and posts the reactivation after confirmation', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [account({ id: 'a2', name: 'Conta Antiga', status: 'ARCHIVED', balance: '0.00' })] },
      'POST /finance/accounts/a2/reactivate': { status: 204 },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reativar' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Reativar a conta "Conta Antiga"?')).toBeTruthy();
    expect(within(dialog).getByText('Volta a aceitar movimentos.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reativar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/accounts/a2/reactivate')).toBe(true));
  });
});

describe('accounts: editing', () => {
  it('sends the holder the user picked', async () => {
    const calls = mockApi({
      'GET /finance/accounts': {
        body: [account({ id: 'a1', name: 'Conta Ficticia', holderPersonId: null, updatedAt: '2026-01-01T00:00:00Z' })],
      },
      'GET /people': { body: [ana] },
      'PATCH /finance/accounts/a1': { body: { id: 'a1' } },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    await screen.findAllByRole('option', { name: 'Ana Sintética' });
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'pe1' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/accounts/a1')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH' && c.path === '/finance/accounts/a1')!.body).toMatchObject({
      holderPersonId: 'pe1',
      expectedUpdatedAt: '2026-01-01T00:00:00Z',
    });
  });

  it('says the account changed elsewhere when the save conflicts', async () => {
    mockApi({
      'GET /finance/accounts': { body: [account({ id: 'a1', name: 'Conta Ficticia', updatedAt: '2026-01-01T00:00:00Z' })] },
      'PATCH /finance/accounts/a1': { status: 409, body: { type: 'x', title: 'Conflito', status: 409 } },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    expect(await screen.findByText('Dados desatualizados:')).toBeTruthy();
    expect(screen.getByText('Esta conta foi alterada noutro lugar.')).toBeTruthy();
  });

  it('shows another refusal as an ordinary error, not as a conflict', async () => {
    mockApi({
      'GET /finance/accounts': { body: [account({ id: 'a1', name: 'Conta Ficticia' })] },
      'PATCH /finance/accounts/a1': {
        status: 422,
        body: { type: 'x', title: 'Inválido', status: 422, detail: 'Instituição inválida fictícia.' },
      },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    expect(await screen.findByText('Instituição inválida fictícia.')).toBeTruthy();
    expect(screen.queryByText('Dados desatualizados:')).toBeNull();
  });
});
