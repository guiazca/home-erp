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

// WEB-04-01: the panel kept its state when another event was opened over it.
describe('opening another event starts from its own state', () => {
  const other = {
    ...irs,
    id: 'manual:e2:2026-11-20',
    date: '2026-11-20',
    title: 'Seguro fictício',
    manual: { ...irs.manual, eventId: 'e2', nominalDate: '2026-11-20' },
  };

  it('neither the removal being confirmed nor the date to move to passes to it', async () => {
    setClock();
    mockApi(routes([irs, other]));
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Remover evento' }));
    expect(screen.getByRole('button', { name: 'Confirmar remoção' })).toBeTruthy();

    await openEvent(/Seguro fictício/);
    expect(screen.queryByRole('button', { name: 'Confirmar remoção' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mover' }).disabled).toBe(true);
  });

  it('a payment chosen for one charge is not offered for another', async () => {
    setClock();
    const charge = (id: string, title: string) => ({
      ...irs,
      id,
      title,
      source: 'RECURRING',
      amount: '10.00',
      currency: 'EUR',
      manual: null,
      expectedChargeId: id,
      link: '/recorrencias',
    });
    mockApi(
      routes([charge('ch1', 'Internet fictícia'), charge('ch2', 'Água fictícia')], {
        'GET /finance/transactions': {
          body: {
            items: [
              {
                id: 't1',
                date: '2026-11-10',
                description: 'Débito',
                amount: '10.00',
                currency: 'EUR',
                kind: 'EXPENSE',
                reversalOfId: null,
              },
            ],
            nextCursor: null,
          },
        },
      }),
    );
    renderWithClient(<CalendarPage me={ME} />);
    await openEvent(/Internet fictícia/);
    await screen.findByRole('option', { name: /Débito/ });
    const select = () => screen.getByRole('option', { name: /Débito/ }).closest('select') as HTMLSelectElement;
    fireEvent.change(select(), { target: { value: 't1' } });
    expect(select().value).toBe('t1');

    await openEvent(/Água fictícia/);
    expect((await screen.findByRole('option', { name: /Débito/ })).closest('select')!.value).toBe('');
  });
});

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
