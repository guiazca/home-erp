// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CalendarPage } from './CalendarPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const irs = {
  id: 'manual:e1:2026-11-30', source: 'MANUAL', date: '2026-11-30', title: 'IRS fictício', detail: null, status: 'FORECAST',
  direction: 'OUT', amount: null, outstanding: null, currency: null, countsInTotal: true, personId: null, link: '/calendario',
  manual: { eventId: 'e1', nominalDate: '2026-11-30', recurring: true, kind: 'TAX' },
};
const response = {
  from: '2026-11-01', to: '2026-11-30', today: '2026-11-26', timezone: 'Europe/Lisbon', events: [irs],
  totalsByCurrency: [{ currency: 'EUR', toPay: '81.000000', withoutAmount: 1 }],
};

describe('CalendarPage', () => {
  it('shows the month grid and the pending list, and marks one occurrence without recording an expense', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const routes = {
      'GET /calendar?from=2026-11-01&to=2026-11-30': { body: response },
      'GET /calendar?from=2025-12-21&to=2027-01-25': { body: response },
      'GET /people': { body: [] },
      'PUT /calendar/events/e1/occurrences/2026-11-30': { body: { id: 'e1' } },
    };
    const calls = mockApi(routes);
    renderWithClient(<MemoryRouter><CalendarPage me={ME} /></MemoryRouter>);

    const grid = await screen.findByRole('table', { name: /Eventos de/ });
    expect(screen.getByText('Por pagar no mês EUR')).toBeTruthy();
    expect(screen.getByText('Mais 1 sem valor conhecido')).toBeTruthy();
    expect(await screen.findByRole('table', { name: 'Vencimentos por resolver' })).toBeTruthy();

    // The state is written, not only drawn as the colour of the border (QA-001 UI-024).
    expect(within(grid).getByRole('button', { name: /IRS fictício/ }).textContent).toContain('Previsto');
    fireEvent.click(within(grid).getByRole('button', { name: /IRS fictício, .*Previsto/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como concluído' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ status: 'PAID' });
    expect(calls.filter((c) => c.path.startsWith('/transactions'))).toHaveLength(0);
  });
});
