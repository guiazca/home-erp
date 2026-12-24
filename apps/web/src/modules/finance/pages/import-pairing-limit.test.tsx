// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, type Me } from '../../../lib/api';
import { TransferPairingPage } from './TransferPairingPage';

const me = { household: { locale: 'pt-PT' } } as Me;

const period = { from: '2026-10-01', to: '2026-10-31' };

function show(response: object) {
  vi.spyOn(api, 'get').mockResolvedValue(response);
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

const side = (description: string, amount: string) => ({
  transactionId: `t-${description}`,
  accountId: 'acc',
  accountName: 'Conta',
  date: '2026-10-02',
  amount,
  currency: 'EUR',
  description,
});

describe('transfer pairing cut at the limit (IMP-020, DE-12)', () => {
  it('says the analysis is incomplete, never that there is no pair', async () => {
    show({ period, candidates: [], crossCurrencyNote: 'nota', truncated: true, limit: 2000, boundaryPairs: null });
    expect(await screen.findByText(/Análise incompleta/)).toBeTruthy();
    expect(screen.queryByText(/Não há transferências por emparelhar/)).toBeNull();
  });

  it('shows the partial pairs under the incomplete-analysis warning', async () => {
    // RED before the fix: the warning said no pair was proposed, and the list was hidden behind it.
    show({
      period,
      candidates: [
        {
          debit: side('Transferência poupança', '-100'),
          credit: side('Entrada poupança', '100'),
          crossCurrency: false,
          impliedRate: null,
          ambiguous: false,
        },
      ],
      crossCurrencyNote: 'nota',
      truncated: true,
      limit: 2000,
      boundaryPairs: null,
    });
    expect(await screen.findByText(/Análise incompleta/)).toBeTruthy();
    expect(screen.getByText('Transferência poupança')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirmar: é uma transferência' })).toBeTruthy();
    expect(screen.queryByText(/nenhum par foi proposto/)).toBeNull();
  });

  it('stays quiet when nothing was cut', async () => {
    show({ period, candidates: [], crossCurrencyNote: 'nota', truncated: false, limit: 2000, boundaryPairs: 0 });
    await screen.findByText('Não há transferências por emparelhar neste período.');
    expect(screen.queryByText(/Análise incompleta/)).toBeNull();
  });

  it('says how many pairs cross the edge of the chosen period, without listing them', async () => {
    show({ period, candidates: [], crossCurrencyNote: 'nota', truncated: false, limit: 2000, boundaryPairs: 2 });
    expect(await screen.findByText(/2 par\(es\) liga\(m\) este período a movimentos de fora dele/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirmar: é uma transferência' })).toBeNull();
  });
});
