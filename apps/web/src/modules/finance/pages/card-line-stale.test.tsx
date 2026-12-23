// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CardLineChoice } from './CardLineChoice';
import { mockApi } from '../../../test-utils';
import type { PreviewRecord, Statement } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const record = {
  id: 'r1',
  lineNumber: 3,
  date: '2026-12-01',
  amount: '120.00',
  currency: 'EUR',
  description: 'Pagamento Fictício',
  externalId: null,
  verdict: 'NEW',
  duplicateReason: null,
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: null,
  suggestedCategoryName: null,
  cardCredit: { suggestion: null, existingPayment: null },
} as unknown as PreviewRecord;

const statement = {
  id: 's1',
  closingDate: '2026-11-01',
  outstanding: '120.00',
  currency: 'EUR',
} as unknown as Statement;

describe('cached statements in the card line choice (#135)', () => {
  it('keeps the statements on screen but warns when refreshing them failed', async () => {
    let fail = false;
    mockApi({
      'GET /finance/cards/k1/statements': () =>
        fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [statement] },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CardLineChoice
          record={record}
          choice={{ kind: 'PAYMENT' }}
          onChange={() => {}}
          cardId="k1"
          currency="EUR"
          categories={[]}
          accounts={[]}
          locale="pt-PT"
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('option', { name: /em aberto/ })).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['statements', 'k1'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByRole('option', { name: /em aberto/ })).toBeTruthy();
  });
});
