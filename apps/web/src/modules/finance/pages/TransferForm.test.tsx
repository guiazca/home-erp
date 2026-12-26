// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { TransferForm } from './TransferForm';
import { mockApi, renderWithClient, type FetchCall } from '../../../test-utils';
import type { Account } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const account = (over: Partial<Account> & Pick<Account, 'id' | 'name' | 'currency'>): Account => ({
  kind: 'ASSET',
  type: 'CHECKING',
  country: 'PT',
  institutionName: null,
  balance: '0.000000',
  status: 'ACTIVE',
  ...over,
});

const EUR_FROM = account({ id: 'a-eur', name: 'Conta Euro Fictícia', currency: 'EUR' });
const EUR_TO = account({ id: 'a-eur-2', name: 'Poupança Euro Fictícia', currency: 'EUR' });
const BRL_TO = account({ id: 'a-brl', name: 'Conta Real Fictícia', currency: 'BRL' });

const render = (accounts: Account[], onDone = vi.fn()) => {
  renderWithClient(<TransferForm accounts={accounts} cards={[]} locale="pt-PT" baseCurrency="EUR" onDone={onDone} />);
  return onDone;
};

const send = (calls: FetchCall[]) => calls.find((c) => c.method === 'POST' && c.path === '/finance/transactions/transfer');

const fillAndSubmit = (to: string, amount: string) => {
  fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-eur' } });
  fireEvent.change(screen.getByLabelText('Para'), { target: { value: to } });
  fireEvent.change(screen.getByLabelText(/Valor enviado/), { target: { value: amount } });
  fireEvent.submit(screen.getByLabelText('Descrição').closest('form')!);
};

describe('transfer: the sent amount is in the currency of the account it leaves', () => {
  it('sends one currency and no received amount between accounts of the same currency', async () => {
    const calls = mockApi({ 'POST /finance/transactions/transfer': { status: 201, body: {} } });
    const onDone = render([EUR_FROM, EUR_TO]);
    fillAndSubmit('a-eur-2', '25');

    await waitFor(() => expect(send(calls)).toBeDefined());
    expect(send(calls)!.body).toMatchObject({ fromAccountId: 'a-eur', toAccountId: 'a-eur-2', currency: 'EUR' });
    expect(send(calls)!.body).not.toHaveProperty('receivedAmount');
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('sends the amount received in the other currency when the accounts differ', async () => {
    const calls = mockApi({ 'POST /finance/transactions/transfer': { status: 201, body: {} } });
    render([EUR_FROM, BRL_TO]);
    fillAndSubmit('a-brl', '25');
    fireEvent.change(screen.getByLabelText('Valor recebido (BRL)'), { target: { value: '140' } });
    fireEvent.submit(screen.getByLabelText('Descrição').closest('form')!);

    await waitFor(() => expect(send(calls)).toBeDefined());
    expect(send(calls)!.body).toMatchObject({ receivedCurrency: 'BRL', currency: 'EUR' });
    // 140 BRL as typed, in the decimal form the API expects (not just "some value").
    expect(String((send(calls)!.body as { receivedAmount: string }).receivedAmount)).toMatch(/^140(\.0+)?$/);
  });

  it('clears the destination when the person picks it as the source', () => {
    render([EUR_FROM, EUR_TO]);
    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-eur' } });
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'a-eur-2' } });
    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-eur-2' } });

    // The destination list no longer offers the source, so the stored destination must not survive it.
    expect(screen.getByLabelText<HTMLSelectElement>('Para').value).toBe('');
  });
});

describe('transfer: the amount label names the currency it is sent in', () => {
  it('labels the sent amount with the currency of the chosen source account', () => {
    render([EUR_FROM, EUR_TO]);
    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-eur' } });
    expect(document.querySelector('label[for="t-amount"]')?.textContent).toBe('Valor enviado (EUR)');
  });
});

describe('transfer: a failed save says what it knows about the result', () => {
  it('treats a 409 as an uncertain result, not as a plain error', async () => {
    mockApi({ 'POST /finance/transactions/transfer': { status: 409, body: { type: 'x', title: 'Conflito', status: 409 } } });
    render([EUR_FROM, EUR_TO]);
    fillAndSubmit('a-eur-2', '25');

    expect(await screen.findByText(/O resultado é incerto/)).toBeTruthy();
  });

  it('shows the server reason for another failure', async () => {
    mockApi({
      'POST /finance/transactions/transfer': {
        status: 422,
        body: { type: 'x', title: 'Dados inválidos', status: 422, detail: 'Saldo insuficiente fictício.' },
      },
    });
    render([EUR_FROM, EUR_TO]);
    fillAndSubmit('a-eur-2', '25');

    expect(await screen.findByText('Saldo insuficiente fictício.')).toBeTruthy();
    expect(screen.queryByText(/O resultado é incerto/)).toBeNull();
  });

  it('shows a lost connection as a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    render([EUR_FROM, EUR_TO]);
    fillAndSubmit('a-eur-2', '25');

    expect(await screen.findByText(/Ligação perdida/)).toBeTruthy();
  });

  it('sends a new idempotency key after a definite refusal, so the corrected retry is a new request', async () => {
    const calls = mockApi({
      'POST /finance/transactions/transfer': {
        status: 422,
        body: { type: 'x', title: 'Dados inválidos', status: 422, detail: 'Valor inválido.' },
      },
    });
    render([EUR_FROM, EUR_TO]);
    fillAndSubmit('a-eur-2', '25');
    expect(await screen.findByText('Valor inválido.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Valor enviado/), { target: { value: '30' } });
    fireEvent.submit(screen.getByLabelText('Descrição').closest('form')!);
    await waitFor(() => expect(calls.filter((c) => c.path === '/finance/transactions/transfer')).toHaveLength(2));

    const [first, second] = calls.filter((c) => c.path === '/finance/transactions/transfer');
    expect((first!.body as { idempotencyKey: string }).idempotencyKey).not.toBe(
      (second!.body as { idempotencyKey: string }).idempotencyKey,
    );
  });
});

describe('transfer: the amount format before an account is chosen', () => {
  // FIN-060: the fallback was always the euro, whatever the currency of the household.
  it('follows the base currency of the household', () => {
    renderWithClient(<TransferForm accounts={[EUR_FROM]} cards={[]} locale="pt-PT" baseCurrency="KWD" onDone={vi.fn()} />);
    const amount = screen.getByLabelText<HTMLInputElement>(/Valor enviado/);
    fireEvent.change(amount, { target: { value: '10,125' } });
    expect(amount.validationMessage).toBe('');
  });
});
