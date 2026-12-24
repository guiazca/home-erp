// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(cleanup);

// Regression (QA 1.2, D6): the «Preço médio / unid.» column divides the whole bill (taxes and
// fixed fees included) by the kWh. The label must say so; the rule itself is an open question.
describe('average unit price column in the bills table', () => {
  it('says the price is all-inclusive, not the energy price only', async () => {
    const bill = {
      id: 'b1',
      periodStart: '2026-01-01',
      periodEnd: '2026-01-31',
      totalAmount: '63.000000',
      currency: 'EUR',
      consumption: '300.000000',
      consumptionUnit: 'kWh',
      averageUnitPrice: '0.210000',
      lineCount: 0,
      pendingSettlement: '0.000000',
      hasSettlement: false,
    };
    mockApi({
      'GET /finance/providers': {
        body: [
          { id: 'p1', name: 'Luz', serviceType: 'electricity', country: null, notes: null, isActive: true, contractCount: 0, billCount: 1 },
        ],
      },
      'GET /finance/bills/history/p1': { body: [bill] },
      'GET /finance/bills/list/p1?limit=20': { body: { items: [bill], nextCursor: null } },
    });
    renderWithClient(<UtilitiesPage me={ME} />);

    await screen.findByRole('heading', { name: 'Luz' });
    expect((await screen.findByRole('columnheader', { name: /Preço médio \/ unid\./ })).textContent).toContain('tudo incluído');
    expect(screen.getByText('0,21 €')).toBeTruthy();
  });
});
