// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CalendarPage } from './CalendarPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const irs = {
  id: 'manual:e1:2026-11-30',
  source: 'MANUAL',
  date: '2026-11-30',
  title: 'IRS fictício',
  detail: null,
  status: 'FORECAST',
  direction: 'OUT',
  amount: null,
  outstanding: null,
  currency: null,
  countsInTotal: true,
  personId: null,
  link: '/calendario',
  manual: { eventId: 'e1', nominalDate: '2026-11-30', recurring: true, kind: 'TAX' },
};

const monthResponse = (events: unknown[]) => ({
  from: '2026-11-01',
  to: '2026-11-30',
  today: '2026-11-26',
  timezone: 'Europe/Lisbon',
  events,
  totalsByCurrency: [{ currency: 'EUR', toPay: '81.000000', withoutAmount: 1 }],
});

const routes = (events: unknown[] = [irs], extra: Record<string, unknown> = {}) => ({
  'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: monthResponse(events) },
  'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: monthResponse(events) },
  'GET /people': { body: [] },
  ...extra,
});

// The month shown is November 2026, so the clock must be set before the page renders.
const setClock = () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
};

const openEvent = async (name: RegExp = /IRS fictício/) => {
  const grid = await screen.findByRole('table', { name: /Eventos de/ });
  fireEvent.click(within(grid).getByRole('button', { name }));
  return grid;
};

describe('calendar occurrences: what the user can do with one date', () => {
  it('cancels only this date, with a PUT for that occurrence', async () => {
    const calls = mockApi(routes([irs], { 'PUT /finance/calendar/events/e1/occurrences/2026-11-30': { body: { id: 'e1' } } }));
    setClock();
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent(/IRS fictício, .*Previsto/);

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar esta data' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ status: 'CANCELLED' });
  });

  it('keeps the move disabled until the date actually changes, then sends the new date', async () => {
    const calls = mockApi(routes([irs], { 'PUT /finance/calendar/events/e1/occurrences/2026-11-30': { body: { id: 'e1' } } }));
    setClock();
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent(/IRS fictício, .*Previsto/);

    const move = screen.getByRole<HTMLButtonElement>('button', { name: 'Mover' });
    expect(move.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Mudar só esta data para'), { target: { value: '2026-12-02' } });
    expect(move.disabled).toBe(false);
    fireEvent.click(move);

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ movedTo: '2026-12-02' });
  });

  it('reopens a cancelled date by clearing its status', async () => {
    const cancelled = { ...irs, status: 'CANCELLED' };
    const calls = mockApi(routes([cancelled], { 'PUT /finance/calendar/events/e1/occurrences/2026-11-30': { body: { id: 'e1' } } }));
    setClock();
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent();

    fireEvent.click(screen.getByRole('button', { name: 'Reabrir' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({ status: null });
  });
});

describe('calendar removal: keeping the event really keeps it', () => {
  it('does not delete the event when the user chooses to keep it', async () => {
    const calls = mockApi(routes([irs], { 'DELETE /finance/calendar/events/e1': { status: 204 } }));
    setClock();
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent();

    fireEvent.click(screen.getByRole('button', { name: 'Remover evento' }));
    fireEvent.click(screen.getByRole('button', { name: 'Não remover' }));

    expect(screen.getByRole('button', { name: 'Remover evento' })).toBeTruthy();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });
});

describe('calendar edit: an emptied end date and amount are cleared, not sent as blanks', () => {
  it('sends the optional end date, amount and currency as null on a series edit', async () => {
    const stored = {
      id: 'e1',
      title: 'IRS fictício',
      kind: 'TAX',
      description: null,
      startDate: '2026-01-30',
      frequency: 'MONTHLY',
      endDate: '2027-06-30',
      amount: '50.000000',
      currency: 'EUR',
      amountIsEstimate: false,
      personId: null,
    };
    const calls = mockApi(
      routes([irs], {
        'GET /finance/calendar/events/e1': { body: stored },
        'PATCH /finance/calendar/events/e1': { body: { id: 'e1' } },
      }),
    );
    setClock();
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent();

    fireEvent.click(screen.getByRole('button', { name: 'Editar a série' }));
    expect(await screen.findByRole('heading', { name: 'Editar evento' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Até (opcional)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Valor (opcional)'), { target: { value: '' } });
    fireEvent.submit(screen.getByLabelText('Título').closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({
      endDate: null,
      amount: null,
      currency: null,
    });
  });
});
