// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
});

const READER = { ...ME, role: 'VIEWER', readOnly: true };
const charge = { id: 'c1', dueDate: '2026-02-05', expectedAmount: '39.900000', status: 'EXPECTED', transactionId: null, reason: null };
const rule = {
  id: 'r1',
  name: 'Internet Ficticia',
  expectedAmount: '39.900000',
  isVariable: false,
  currency: 'EUR',
  frequency: 'MONTHLY',
  dayOfMonth: 5,
  categoryId: null,
  accountId: null,
  contractId: null,
  responsiblePersonId: null,
  startDate: '2026-01-05',
  toleranceDays: 5,
  variancePercent: '10',
  isActive: true,
  category: null,
  account: null,
  nextCharges: [charge],
  dismissedCount: 0,
};
const ROUTES = {
  'GET /finance/recurring': { body: [rule] },
  'GET /finance/accounts': { body: [] },
  'GET /finance/categories/flat': { body: [] },
  'GET /finance/contracts': { body: [] },
  'GET /people': { body: [] },
};

describe('discarding a charge is a write (UI-RO-01, #152)', () => {
  it('a read-only member sees the charge but no discard action', async () => {
    mockApi(ROUTES);
    renderWithClient(<RecurringPage me={READER} />);
    expect((await screen.findAllByText('Internet Ficticia')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Descartar a cobrança/ })).toBeNull();
  });

  it('a member who can write keeps the discard action', async () => {
    mockApi(ROUTES);
    renderWithClient(<RecurringPage me={ME} />);
    expect(await screen.findByRole('button', { name: /Descartar a cobrança/ })).toBeTruthy();
  });
});
