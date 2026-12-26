// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { IncomeForm } from './IncomeForm';
import { mockApi, renderWithClient } from '../../../test-utils';
import type { Account } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const accounts = [
  {
    id: 'a-bank',
    name: 'Conta Fictícia',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    country: 'PT',
    institutionName: null,
    balance: '0.000000',
    status: 'ACTIVE',
  },
  {
    id: 'a-brl',
    name: 'Conta Brasil Fictícia',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'BRL',
    country: 'BR',
    institutionName: null,
    balance: '0.000000',
    status: 'ACTIVE',
  },
] as unknown as Account[];

const render = (onDone = vi.fn()) => {
  renderWithClient(<IncomeForm accounts={accounts} categories={[]} defaultCurrency="EUR" onDone={onDone} />);
  return onDone;
};

const fill = (account?: string) => {
  fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Receita fictícia' } });
  if (account) fireEvent.change(screen.getByLabelText('Conta'), { target: { value: account } });
  fireEvent.submit(screen.getByLabelText('Descrição').closest('form')!);
};

describe('IncomeForm: the money is sent in the currency of the account it lands in', () => {
  it('does not send an income without an account, and says which field is missing (WEB-07-10)', async () => {
    const calls = mockApi({ 'POST /finance/transactions/income': { status: 201, body: {} } });
    render();
    fill();

    expect(await screen.findByText('Escolha a conta onde a receita entra.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('uses the currency of the chosen account', async () => {
    const calls = mockApi({ 'POST /finance/transactions/income': { status: 201, body: {} } });
    render();
    fill('a-brl');

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ accountId: 'a-brl', currency: 'BRL' });
  });

  it('calls onDone once the income is saved', async () => {
    mockApi({ 'POST /finance/transactions/income': { status: 201, body: {} } });
    const onDone = render();
    fill('a-bank');

    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });
});

describe('IncomeForm: a failed save says what it knows about the result', () => {
  it('treats a 409 as an uncertain result and blocks a blind second save', async () => {
    mockApi({ 'POST /finance/transactions/income': { status: 409, body: { type: 'x', title: 'Conflito', status: 409 } } });
    render();
    fill('a-bank');

    expect(await screen.findByText(/O resultado é incerto/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Resultado incerto' }).disabled).toBe(true);
  });

  it('shows another server failure as an error, not as an uncertain result', async () => {
    mockApi({
      'POST /finance/transactions/income': {
        status: 500,
        body: { type: 'x', title: 'Falha interna', status: 500, detail: 'Falha fictícia.' },
      },
    });
    render();
    fill('a-bank');

    // The server's detail is not shown for a 500; the screen says it is a server error.
    expect(await screen.findByText(/Erro no servidor\. Tente novamente\./)).toBeTruthy();
    expect(screen.queryByText(/O resultado é incerto/)).toBeNull();
  });

  it('shows a network failure as a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    render();
    fill('a-bank');

    expect(await screen.findByText(/Ligação perdida\. Verifique a sua rede/)).toBeTruthy();
  });
});
