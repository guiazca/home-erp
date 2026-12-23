// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Synthetic bill: distinct total per index, so rows can be told apart. */
const bill = (i: number) => ({
  id: `b${String(i).padStart(3, '0')}`,
  periodStart: `2026-01-01`,
  periodEnd: `2026-01-28`,
  totalAmount: `${i}.00`,
  currency: 'EUR',
  consumption: null,
  consumptionUnit: null,
  averageUnitPrice: null,
  lineCount: 0,
  pendingSettlement: '0.000000',
  hasSettlement: false,
});

const rows = () => document.querySelectorAll('tbody tr').length;

function providerRoutes(extra: Parameters<typeof mockApi>[0]) {
  return {
    'GET /finance/providers': {
      body: [
        { id: 'p1', name: 'Luz', serviceType: 'electricity', country: null, notes: null, isActive: true, contractCount: 0, billCount: 25 },
      ],
    },
    // The 36-bill window, kept for comparison and chart.
    'GET /finance/bills/history/p1': { body: Array.from({ length: 25 }, (_, i) => bill(i + 1)) },
    ...extra,
  };
}

describe('bill list paged by cursor (DE-12)', () => {
  it('shows the first page and appends the next one with «Mostrar mais»', async () => {
    const page1 = Array.from({ length: 20 }, (_, i) => bill(i + 1));
    const page2 = Array.from({ length: 5 }, (_, i) => bill(i + 21));
    const calls = mockApi(
      providerRoutes({
        'GET /finance/bills/list/p1?limit=20': { body: { items: page1, nextCursor: 'b020' } },
        'GET /finance/bills/list/p1?limit=20&cursor=b020': { body: { items: page2, nextCursor: null } },
      }),
    );
    renderWithClient(<UtilitiesPage me={ME} />);
    await screen.findByRole('heading', { name: 'Luz' });

    await waitFor(() => expect(rows()).toBe(20));
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais' }));

    await waitFor(() => expect(rows()).toBe(25));
    expect(screen.queryByRole('button', { name: 'Mostrar mais' })).toBeNull();
    expect(calls.some((c) => c.path === '/finance/bills/list/p1?limit=20&cursor=b020')).toBe(true);
  });

  it('a failed next page keeps the rows on screen and offers a retry', async () => {
    const page1 = Array.from({ length: 20 }, (_, i) => bill(i + 1));
    let failNext = true;
    mockApi(
      providerRoutes({
        'GET /finance/bills/list/p1?limit=20': { body: { items: page1, nextCursor: 'b020' } },
        'GET /finance/bills/list/p1?limit=20&cursor=b020': () =>
          failNext ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: { items: [bill(21)], nextCursor: null } },
      }),
    );
    renderWithClient(<UtilitiesPage me={ME} />);
    await screen.findByRole('heading', { name: 'Luz' });
    await waitFor(() => expect(rows()).toBe(20));

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(rows()).toBe(20);
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();

    failNext = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(rows()).toBe(21));
  });

  it('says there are no bills when the provider has none', async () => {
    mockApi({
      'GET /finance/providers': {
        body: [
          { id: 'p1', name: 'Luz', serviceType: 'electricity', country: null, notes: null, isActive: true, contractCount: 0, billCount: 0 },
        ],
      },
      'GET /finance/bills/history/p1': { body: [] },
      'GET /finance/bills/list/p1?limit=20': { body: { items: [], nextCursor: null } },
    });
    renderWithClient(<UtilitiesPage me={ME} />);
    await screen.findByRole('heading', { name: 'Luz' });
    expect(await screen.findByText('Ainda não há faturas deste fornecedor.')).toBeTruthy();
  });
});

describe('settlement state in the bill list (review of DE-12)', () => {
  it('recording an adjustment updates the settlement state of the list row', async () => {
    let settled = false;
    const listRow = () => ({
      ...bill(1),
      pendingSettlement: settled ? '0.000000' : '20.000000',
      hasSettlement: true,
    });
    const settlement = () => ({
      billId: 'b001',
      currency: 'EUR',
      billTotal: '1.000000',
      reduced: settled ? '20.000000' : '0.000000',
      reopened: '0.000000',
      pending: settled ? '0.000000' : '20.000000',
      billed: '1.000000',
      paid: '1.000000',
      outstanding: '0.000000',
      adjustments: settled
        ? [
            {
              id: 'a1',
              kind: 'REDUCTION',
              amount: '20.000000',
              note: null,
              createdAt: '2026-12-01T10:00:00Z',
              revokedAt: null,
              revokeReason: null,
            },
          ]
        : [],
    });
    const calls = mockApi(
      providerRoutes({
        'GET /finance/bills/list/p1?limit=20': () => ({ body: { items: [listRow()], nextCursor: null } }),
        'GET /finance/bills/b001/settlement': () => ({ body: settlement() }),
        'POST /finance/bills/b001/adjustments': () => {
          settled = true;
          return { status: 201, body: {} };
        },
      }),
    );
    renderWithClient(<UtilitiesPage me={ME} />);
    await screen.findByRole('heading', { name: 'Luz' });

    fireEvent.click(await screen.findByRole('button', { name: /Regularização pendente na fatura de/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'O fornecedor reduziu a fatura' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(await screen.findByRole('button', { name: /Valores devolvidos na fatura de/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Regularização pendente na fatura de/ })).toBeNull();
  });
});
