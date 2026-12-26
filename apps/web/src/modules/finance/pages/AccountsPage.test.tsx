// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AccountsPage } from './AccountsPage';
import type { Account } from '../../../lib/api';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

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
    mockApi({
      'GET /finance/accounts': { body: [account({}), account({ id: 'a2', name: 'Conta Antiga', status: 'ARCHIVED', balance: '-5.00' })] },
    });
    renderWithClient(<AccountsPage me={ME} />);

    const active = (await screen.findByText('Conta Ficticia')).closest('tr')!;
    expect(within(active).getByRole('button', { name: 'Arquivar' })).toBeTruthy();
    expect(active.textContent).toMatch(/1\s?234,50/);

    const archived = screen.getByText('Conta Antiga').closest('tr')!;
    expect(within(archived).getByText('Arquivada')).toBeTruthy();
    expect(within(archived).getByRole('button', { name: 'Reativar' })).toBeTruthy();
    expect(archived.querySelector('.negative')).not.toBeNull();
  });

  it('shows the balance of today, and the projected one only when it differs (FIN-017)', async () => {
    mockApi({
      'GET /finance/accounts': {
        body: [
          account({ currentBalance: '1000.00', balance: '1234.50' }),
          account({ id: 'a2', name: 'Conta Igual', currentBalance: '5.00', balance: '5.00' }),
        ],
      },
    });
    renderWithClient(<AccountsPage me={ME} />);

    const differs = (await screen.findByText('Conta Ficticia')).closest('tr')!;
    expect(differs.textContent).toMatch(/1\s?000,00/);
    expect(differs.textContent).toMatch(/previsto 1\s?234,50/);
    const same = screen.getByText('Conta Igual').closest('tr')!;
    expect(same.textContent).not.toContain('previsto');
  });

  it('does not show a forecast when today and the projection are the same amount, written with different decimals', async () => {
    mockApi({
      'GET /finance/accounts': { body: [account({ id: 'a3', name: 'Conta Mesmo Valor', currentBalance: '5.00', balance: '5.000000' })] },
    });
    renderWithClient(<AccountsPage me={ME} />);

    const row = (await screen.findByText('Conta Mesmo Valor')).closest('tr')!;
    expect(row.textContent).not.toContain('previsto');
  });

  it('keeps the page title while the accounts are loading', () => {
    mockApi({ 'GET /finance/accounts': { body: [] } });
    renderWithClient(<AccountsPage me={ME} />);

    expect(screen.getByRole('heading', { name: 'Contas' })).toBeTruthy();
  });

  it('does not archive when the user declines the confirmation', async () => {
    const calls = mockApi({ 'GET /finance/accounts': { body: [account({})] } });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    const dialog = screen.getByRole('dialog', { name: 'Arquivar a conta "Conta Ficticia"?' });
    expect(dialog.textContent).toContain('O saldo e o histórico mantêm-se');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.path.endsWith('/archive'))).toBe(false);
  });

  it('archives after confirmation', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [account({})] },
      'POST /finance/accounts/a1/archive': { status: 201, body: { id: 'a1', status: 'ARCHIVED' } },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/accounts/a1/archive')).toBe(true));
  });

  it('shows the server error when archiving fails', async () => {
    mockApi({
      'GET /finance/accounts': { body: [account({})] },
      'POST /finance/accounts/a1/archive': {
        status: 409,
        body: { type: 'x', title: 'Conflito', status: 409, detail: 'A conta foi alterada entretanto.' },
      },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Arquivar' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Arquivar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('A conta foi alterada entretanto.');
  });

  it('creates an account sending a decimal point even when typed with a comma, and labels every field', async () => {
    const calls = mockApi({
      'GET /finance/accounts': { body: [account({})] },
      'POST /finance/accounts': { status: 201, body: { id: 'n1' } },
    });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Nova Ficticia' } });
    fireEvent.change(screen.getByLabelText('Saldo inicial'), { target: { value: '10,50' } });
    expect(screen.getByLabelText('Tipo')).toBeTruthy();
    expect(screen.getByLabelText('Moeda')).toBeTruthy();
    expect(screen.getByLabelText('País')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/accounts')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/accounts')!.body as Record<string, unknown>;
    expect(body.name).toBe('Nova Ficticia');
    expect(body.openingBalance).toBe('10.50');
    expect(typeof body.openingBalance).toBe('string');
  });

  it('shows an empty state when there are no accounts', async () => {
    mockApi({ 'GET /finance/accounts': { body: [] } });
    renderWithClient(<AccountsPage me={ME} />);
    expect(await screen.findByText('Ainda não há contas.')).toBeTruthy();
  });

  it('shows the account type, and edits institution and opening balance only without movements', async () => {
    const calls = mockApi({
      'GET /finance/accounts': {
        body: [
          account({ id: 'a1', name: 'Sem Movimentos', openingBalance: '10.00', hasMovements: false, institutionName: 'Banco Ficticio' }),
          account({ id: 'a2', name: 'Com Movimentos', openingBalance: '10.00', hasMovements: true }),
        ],
      },
      'PATCH /finance/accounts/a1': { body: { id: 'a1' } },
    });
    renderWithClient(<AccountsPage me={ME} />);

    const row = (await screen.findByText('Sem Movimentos')).closest('tr')!;
    expect(row.textContent).toContain('Conta corrente');

    fireEvent.click(within(row).getByRole('button', { name: 'Editar' }));
    fireEvent.change(await screen.findByLabelText('Saldo inicial', { selector: '#ae-balance' }), { target: { value: '25,50' } });
    fireEvent.change(screen.getByLabelText('Instituição'), { target: { value: 'Outro Banco' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/finance/accounts/a1')).toBe(true));
    const sent = calls.find((c) => c.method === 'PATCH')!;
    expect(JSON.stringify(sent.body)).toContain('"openingBalance":"25.50"');
    expect(JSON.stringify(sent.body)).toContain('"institutionName":"Outro Banco"');

    cleanup();
    renderWithClient(<AccountsPage me={ME} />);
    const locked = (await screen.findByText('Com Movimentos')).closest('tr')!;
    fireEvent.click(within(locked).getByRole('button', { name: 'Editar' }));
    expect(screen.queryByLabelText('Saldo inicial', { selector: '#ae-balance' })).toBeNull();
  });

  it('marks an empty required name as invalid through native constraint validation', async () => {
    mockApi({ 'GET /finance/accounts': { body: [account({})] } });
    renderWithClient(<AccountsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova conta' }));

    const nameField = screen.getByLabelText<HTMLInputElement>('Nome');
    fireEvent.change(nameField, { target: { value: '' } });

    // O campo é obrigatório: o navegador bloqueia a submissão com a sua própria mensagem.
    // A aplicação não mostra mensagem própria (observação OBS-UI-01 do relatório).
    expect(nameField.required).toBe(true);
    expect(nameField.validity.valueMissing).toBe(true);
  });
});
