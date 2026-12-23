// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const base = {
  id: 'r1',
  name: 'Netflix Ficticia',
  expectedAmount: '15.990000',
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

const routes = {
  'GET /accounts': { body: [] },
  'GET /categories/flat': { body: [] },
  'GET /contracts': { body: [] },
  'GET /people': { body: [] },
};

describe('recurring rule end date', () => {
  it('says when a rule ends, and says nothing for an open-ended rule', async () => {
    mockApi({
      ...routes,
      'GET /recurring': {
        body: [
          { ...base, endDate: '2026-06-30' },
          { ...base, id: 'r2', name: 'Ginásio Ficticio', endDate: null },
        ],
      },
    });
    renderWithClient(<RecurringPage me={ME} />);

    expect(await screen.findByText('Termina em 30/06/2026')).toBeTruthy();
    expect(screen.getAllByText(/Termina em/)).toHaveLength(1);
  });

  it('offers how the end applies only once an end date is set', async () => {
    mockApi({ ...routes, 'GET /recurring': { body: [] } });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    // Without an end date there is nothing to choose.
    expect(screen.queryByLabelText('Ao terminar')).toBeNull();
    fireEvent.change(screen.getByLabelText('Data de fim (opcional, ex.: subscrição cancelada)'), { target: { value: '2026-06-30' } });
    fireEvent.change(screen.getByLabelText('Ao terminar'), { target: { value: 'NEXT_DUE' } });
    expect(screen.getByLabelText('Ao terminar')).toHaveProperty('value', 'NEXT_DUE');
  });

  it('the edit form shows the end date the rule has', async () => {
    mockApi({ ...routes, 'GET /recurring': { body: [{ ...base, endDate: '2026-06-30' }] } });
    renderWithClient(<RecurringPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(screen.getByLabelText('Data de fim (opcional, ex.: subscrição cancelada)')).toHaveProperty('value', '2026-06-30');
  });
});
