// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

// Keyboard users open the rule form from a button: focus must move into the form (UI-013).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

function renderPage() {
  mockApi({
    'GET /finance/recurring': { body: [rule] },
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: [] },
    'GET /finance/contracts': { body: [] },
    'GET /people': { body: [] },
  });
  return renderWithClient(<RecurringPage me={ME} />);
}

describe('recurring rule form takes the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Nova recorrência»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Nova recorrência' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Nova recorrência', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Editar» on a rule', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Editar «Internet Ficticia»', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
