// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Me } from '../../../lib/api';
import { TransferPairingPage } from './TransferPairingPage';

const ME = { household: { locale: 'pt-PT' } } as Me;
const READER = { ...ME, role: 'VIEWER', readOnly: true } as Me;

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

function show(me: Me) {
  vi.spyOn(api, 'get').mockResolvedValue(candidates);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TransferPairingPage me={me} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('TransferPairingPage for a read-only member (UI-RO-01, #152)', () => {
  it('shows the candidate pair but no confirm action', async () => {
    show(READER);
    expect(await screen.findByText('Transferência Conta A')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirmar: é uma transferência' })).toBeNull();
  });

  it('keeps the confirm action for a member who can write', async () => {
    show(ME);
    expect(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' })).toBeTruthy();
  });
});
