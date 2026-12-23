// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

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
  nextCharges: [],
  dismissedCount: 0,
};

const open = (me: Me) => {
  mockApi({
    'GET /finance/recurring': { body: [rule] },
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/contracts': { body: [] },
    'GET /people': { body: [] },
  });
  renderWithClient(<RecurringPage me={me} />);
};

describe('recurring screen for a read-only member (UI-RO-01, #152)', () => {
  it('lists the rules but offers no create, edit or pause actions', async () => {
    open(READER);
    expect(await screen.findByText('Internet Ficticia')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nova recorrência' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pausar' })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    expect(await screen.findByText('Internet Ficticia')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nova recorrência' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeTruthy();
  });
});
