// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CardRefundForm } from './CardTools';
import { CardPaymentForm } from './CardPaymentForm';
import { mockApi, withDataRouter } from '../../../test-utils';
import type { Account, CardSummary, Category, Transaction } from '../../../lib/api';
import { todayIso } from '../../../lib/format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card: CardSummary = {
  id: 'k1',
  name: 'Cartão Fictício',
  lastFour: '0000',
  currency: 'EUR',
  institutionName: null,
  paymentAccount: null,
  creditLimit: null,
  currentDebt: '0.00',
  creditBalance: '0.00',
  accountId: 'acc1',
  availableLimit: null,
  closingDay: 1,
  dueDay: 10,
  status: 'ACTIVE',
};

const purchase: Transaction = {
  id: 't1',
  kind: 'EXPENSE',
  status: 'POSTED',
  description: 'Compra Fictícia',
  amount: '25.00',
  currency: 'EUR',
  date: '2026-11-10',
} as unknown as Transaction;

const purchasesPath = `/finance/transactions?${new URLSearchParams({
  kind: 'EXPENSE',
  accountId: 'acc1',
  limit: '50',
  purchasedTo: todayIso(),
}).toString()}`;

describe('cached card purchases in the refund form (#135)', () => {
  it('keeps the purchases on screen but warns when refreshing them failed', async () => {
    let fail = false;
    mockApi({
      'GET /finance/categories/flat': { body: [] },
      [`GET ${purchasesPath}`]: () =>
        fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: { items: [purchase], nextCursor: null } },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      withDataRouter(
        <QueryClientProvider client={client}>
          <CardRefundForm card={card} locale="pt-PT" onClose={() => {}} />
        </QueryClientProvider>,
      ),
    );

    expect(await screen.findByRole('option', { name: /Compra Fictícia/ })).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['transactions', 'card-purchases'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByRole('option', { name: /Compra Fictícia/ })).toBeTruthy();
  });

  it('payment form: bank candidates stay listed but warn when refreshing them failed (#135)', async () => {
    let fail = false;
    const bank = { id: 'bank1', name: 'Conta Fictícia', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' } as unknown as Account;
    mockApi({
      'GET /finance/cards/k1/statements': { body: [] },
      [`GET /finance/transactions/card-payment-candidates?fromAccountId=bank1&amount=25.00&date=${todayIso()}`]: () =>
        fail
          ? { status: 500, body: { title: 'Erro interno', status: 500 } }
          : { body: [{ id: 'e1', date: '2026-12-10', description: 'Despesa Fictícia' }] },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      withDataRouter(
        <QueryClientProvider client={client}>
          <CardPaymentForm card={card} accounts={[bank]} locale="pt-PT" initialFromAccountId="bank1" onDone={() => {}} />
        </QueryClientProvider>,
      ),
    );
    fireEvent.change(screen.getByLabelText(/Valor \(EUR\)/), { target: { value: '25,00' } });

    expect(await screen.findByText(/Despesa Fictícia/)).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['card-payment-candidates'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByText(/Despesa Fictícia/)).toBeTruthy();
  });

  it('the refund form keeps its income categories on screen but warns when refreshing them failed (#135)', async () => {
    let fail = false;
    const salary = { id: 'cat2', type: 'INCOME', parentId: 'p2', path: 'Reembolsos' } as unknown as Category;
    mockApi({
      'GET /finance/categories/flat': () => (fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [salary] }),
      [`GET ${purchasesPath}`]: { body: { items: [], nextCursor: null } },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      withDataRouter(
        <QueryClientProvider client={client}>
          <CardRefundForm card={card} locale="pt-PT" onClose={() => {}} />
        </QueryClientProvider>,
      ),
    );

    expect(await screen.findByRole('option', { name: 'Reembolsos' })).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['categories'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Reembolsos' })).toBeTruthy();
  });
});
