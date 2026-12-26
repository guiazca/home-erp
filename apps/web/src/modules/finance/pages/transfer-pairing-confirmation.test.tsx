// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Me } from '../../../lib/api';
import { TransferPairingPage } from './TransferPairingPage';

const me = { household: { locale: 'pt-PT' } } as Me;

const side = (transactionId: string, accountName: string, amount: string) => ({
  transactionId,
  description: `Transferência ${accountName}`,
  date: '2026-11-20',
  accountName,
  amount,
  currency: 'EUR',
});

const candidates = {
  period: { from: '2026-11-01', to: '2026-11-30' },
  truncated: false,
  limit: 2000,
  boundaryPairs: 0,
  crossCurrencyNote: 'nota',
  candidates: [
    {
      debit: side('t-debit', 'Conta A', '-100.00'),
      credit: side('t-credit', 'Conta B', '100.00'),
      crossCurrency: false,
      ambiguous: false,
    },
  ],
};

function show() {
  vi.spyOn(api, 'get').mockResolvedValue(candidates);
  const post = vi.spyOn(api, 'post').mockResolvedValue({});
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TransferPairingPage me={me} />
    </QueryClientProvider>,
  );
  return post;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('UI-019: pairing needs an explicit confirmation', () => {
  it('a first click does not pair; it explains what is lost', async () => {
    const post = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));

    expect(screen.getByText(/as duas transações originais ficam canceladas/i)).toBeTruthy();
    expect(screen.getByText(/pode desfazer o emparelhamento na lista de Movimentos/i)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('cancelling the confirmation sends nothing', async () => {
    const post = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByText(/as duas transações originais ficam canceladas/i)).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('confirming pairs the two original transactions', async () => {
    const post = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith(
      '/finance/transfers/pair',
      expect.objectContaining({ debitTransactionId: 't-debit', creditTransactionId: 't-credit' }),
    );
  });

  it('after a successful pairing the confirmation closes, so it does not reopen for the same pair (WEB-08-20)', async () => {
    const post = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText(/as duas transações originais ficam canceladas/i)).toBeNull());
  });
});
