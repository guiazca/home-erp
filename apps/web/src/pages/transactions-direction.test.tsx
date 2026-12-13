// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (id: string, kind: string, description: string, accounts: Array<{ name: string; kind: string; amount: string }>) => ({
  id, kind, status: 'CLEARED', description, date: '2026-12-07', merchant: null, category: null,
  accounts: accounts.map((a, i) => ({ id: `${id}-${i}`, ...a })), amount: '70.000000',
  currency: 'EUR', refundLinked: '0.000000', installment: null,
});

// UI-032: the arrow shows where the money went, whatever order the postings were written in.
describe('account arrow in the transactions list', () => {
  it('a card payment reads from the bank to the card', async () => {
    mockApi({
      'GET /accounts': { body: [] },
      'GET /categories/flat': { body: [] },
      'GET /cards': { body: [] },
      'GET /transactions?limit=100': {
        body: {
          items: [
            row('p', 'CARD_PAYMENT', 'Pagamento de fatura — Visa fictício', [
              { name: 'Visa fictício', kind: 'LIABILITY', amount: '70.000000' },
              { name: 'Banco fictício', kind: 'ASSET', amount: '-70.000000' },
            ]),
            row('t', 'TRANSFER', 'Poupança fictícia', [
              { name: 'Banco fictício', kind: 'ASSET', amount: '-70.000000' },
              { name: 'Poupança fictícia', kind: 'ASSET', amount: '70.000000' },
            ]),
          ],
          nextCursor: null,
        },
      },
    });
    renderWithClient(
      <MemoryRouter>
        <TransactionsPage me={ME} />
      </MemoryRouter>,
    );
    expect(await screen.findByText('Banco fictício → Visa fictício')).toBeTruthy();
    expect(screen.queryByText('Visa fictício → Banco fictício')).toBeNull();
    expect(screen.getByText('Banco fictício → Poupança fictícia')).toBeTruthy();
  });
});
