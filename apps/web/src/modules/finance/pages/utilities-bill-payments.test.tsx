// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// FIN-018 (FIN-A2): a service bill without a contract must be settleable by linking an existing debit.
describe('service bill without a contract (FIN-018)', () => {
  it('offers the payment panel on the bill and sends the link to the bill, not to a contract', async () => {
    const bill = {
      id: 'b1',
      periodStart: '2026-10-15',
      periodEnd: '2026-11-14',
      totalAmount: '42.300000',
      currency: 'EUR',
      consumption: null,
      consumptionUnit: null,
      averageUnitPrice: null,
      lineCount: 0,
      pendingSettlement: '0.000000',
      hasSettlement: false,
    };
    const calls = mockApi({
      'GET /finance/providers': {
        body: [
          {
            id: 'p1',
            name: 'EDP Comercial',
            serviceType: 'electricity',
            country: null,
            notes: null,
            isActive: true,
            contractCount: 0,
            billCount: 1,
          },
        ],
      },
      'GET /finance/bills/history/p1': { body: [bill] },
      'GET /finance/bills/list/p1?limit=20': { body: { items: [bill], nextCursor: null } },
      'GET /finance/transactions?kind=EXPENSE&limit=200': { body: { items: [], nextCursor: null } },
      'GET /finance/bills/b1/audit': {
        body: {
          currency: 'EUR',
          contracted: null,
          billed: '42.300000',
          debited: '0.000000',
          status: 'PAYMENT_NOT_FOUND',
          findings: [],
          notes: [],
          payments: [],
          alerts: null,
        },
      },
      'GET /finance/bills/b1/settlement': { body: { currency: 'EUR', pending: '0.000000', adjustments: [] } },
    });
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pagamentos da fatura de 15/10/2026' }));
    expect(await screen.findByLabelText('Ligar um débito a esta fatura')).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith('/finance/contracts/'))).toBe(false);
  });
});
