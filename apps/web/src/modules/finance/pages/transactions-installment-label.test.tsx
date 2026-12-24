// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(cleanup);

// Regression (QA 1.2, D3): the installment number is already in the description
// («(3/3)») and the row also showed a «3/3» badge: the same information twice.
describe('installment label on the transactions list', () => {
  it('shows the installment number once, in the description', async () => {
    const row = {
      id: 'i1',
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Cadeira ficticia (3/3)',
      date: '2026-12-10',
      merchant: null,
      category: null,
      accounts: [{ id: 'a', name: 'Banco', kind: 'ASSET', amount: '-1.000000' }],
      amount: '200.000000',
      currency: 'EUR',
      refundLinked: '0.000000',
      reversalOfId: null,
      installment: { sequence: 3, total: 3, planDescription: 'Cadeira ficticia' },
    };
    mockApi({
      'GET /finance/accounts': { body: [] },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/cards': { body: [] },
      'GET /finance/transactions?limit=100': { body: { items: [row], nextCursor: null } },
    });
    renderWithClient(<TransactionsPage me={ME} />);

    const cell = (await screen.findByText('Cadeira ficticia (3/3)', { exact: false })).closest('td')!;
    expect(cell.textContent).toBe('Cadeira ficticia (3/3)');
    expect(screen.queryByText('3/3', { exact: true })).toBeNull();
  });
});
