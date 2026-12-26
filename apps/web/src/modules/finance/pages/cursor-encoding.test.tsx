// @vitest-environment jsdom
/**
 * WEB-04-19: a cursor is opaque and may contain characters that mean something in a query
 * string (`+`, `=`). Every page request must encode it, or the server reads another value.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = {
  id: 'p1',
  name: 'Telecom Ficticia',
  serviceType: null,
  country: null,
  notes: null,
  isActive: true,
  contractCount: 1,
  billCount: 21,
};
const contract = {
  id: 'c1',
  name: 'Internet',
  provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null },
  category: null,
  priceType: 'FIXED',
  customerRef: null,
  contractedAmount: '39.900000',
  discountAmount: null,
  toleranceAmount: '0.000000',
  expectedToday: '39.900000',
  currency: 'EUR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  endDate: null,
  promoEndsOn: null,
  isActive: true,
  billCount: 21,
};
const bill = (i: number, periodEnd: string) => ({ id: `b${i}`, periodEnd, totalAmount: '39.900000', currency: 'EUR' });
const getPaths = (list: FetchCall[]) => list.filter((c) => c.method === 'GET').map((c) => c.path);

describe('WEB-04-19: the cursor is encoded in the next-page request', () => {
  const cursor = 'b+19=';
  const first = Array.from({ length: 20 }, (_, i) => bill(i, `2026-06-${String(i + 1).padStart(2, '0')}`));

  it('asks for the next page of contract bills with the cursor percent-encoded', async () => {
    const list = mockApi({
      'GET /finance/contracts': { body: [contract] },
      'GET /finance/providers': { body: [provider] },
      'GET /finance/categories/flat': { body: [] },
      'GET /people': { body: [] },
      'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
      'GET /finance/transactions?kind=EXPENSE&limit=200': { body: { items: [], nextCursor: null } },
      'GET /finance/contracts/c1/bills': { body: { items: first, nextCursor: cursor } },
      [`GET /finance/contracts/c1/bills?cursor=${encodeURIComponent(cursor)}`]: { body: { items: [], nextCursor: null } },
    });
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar mais faturas' }));

    await vi.waitFor(() => expect(getPaths(list)).toContain('/finance/contracts/c1/bills?cursor=b%2B19%3D'));
  });
});
