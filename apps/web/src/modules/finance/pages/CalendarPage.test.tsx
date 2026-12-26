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
const response = {
  from: '2026-11-01',
  to: '2026-11-30',
  today: '2026-11-26',
  timezone: 'Europe/Lisbon',
  events: [irs],
  totalsByCurrency: [{ currency: 'EUR', toPay: '81.000000', withoutAmount: 1 }],
};

describe('CalendarPage', () => {
  it('shows the month grid and the pending list, and marks one occurrence without recording an expense', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const routes = {
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: response },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: response },
      'GET /people': { body: [] },
      'PUT /finance/calendar/events/e1/occurrences/2026-11-30': { body: { id: 'e1' } },
    };
    const calls = mockApi(routes);
    renderWithClient(<CalendarPage me={ME} />);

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
    expect(calls.filter((c) => c.path.startsWith('/finance/transactions'))).toHaveLength(0);
  });
});

describe('filtering by account or card', () => {
  it('asks the server for the events of the chosen account or card', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const accounts = [{ id: 'a1', name: 'Cartão Ficticio', currency: 'EUR', status: 'ACTIVE', kind: 'LIABILITY', type: 'CREDIT_CARD' }];
    const calls = mockApi({
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: response },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: response },
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30&accountId=a1': { body: { ...response, events: [] } },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25&accountId=a1': { body: { ...response, events: [] } },
      'GET /people': { body: [] },
      'GET /finance/accounts': { body: accounts },
    });
    renderWithClient(<CalendarPage me={ME} />);

    await screen.findByRole('option', { name: 'Cartão Ficticio' });
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: 'a1' } });

    await waitFor(() => expect(calls.some((c) => c.path.includes('accountId=a1'))).toBe(true));
  });
});

describe('filtering by currency (FIN-053)', () => {
  it('asks the server only once the three letters are written', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const calls = mockApi({
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: response },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: response },
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30&currency=BRL': { body: { ...response, events: [] } },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25&currency=BRL': { body: { ...response, events: [] } },
      'GET /people': { body: [] },
    });
    renderWithClient(<CalendarPage me={ME} />);

    const field = await screen.findByLabelText('Moeda');
    fireEvent.change(field, { target: { value: 'b' } });
    fireEvent.change(field, { target: { value: 'br' } });
    fireEvent.change(field, { target: { value: 'brl' } });

    await waitFor(() => expect(calls.some((c) => c.path.includes('currency=BRL'))).toBe(true));
    expect(calls.filter((c) => c.path.includes('currency=') && !c.path.includes('currency=BRL'))).toEqual([]);
  });
});

describe('removing a manual event (#281)', () => {
  const routesFor = (extra: Record<string, unknown>) => ({
    'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: response },
    'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: response },
    'GET /people': { body: [] },
    ...extra,
  });
  const openDetail = async () => {
    const grid = await screen.findByRole('table', { name: /Eventos de/ });
    fireEvent.click(within(grid).getByRole('button', { name: /IRS fictício, .*Previsto/ }));
  };

  it('removes the event only after a confirmation step', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const calls = mockApi(routesFor({ 'DELETE /finance/calendar/events/e1': { status: 204 } }));
    renderWithClient(<CalendarPage me={ME} />);
    await openDetail();

    fireEvent.click(screen.getByRole('button', { name: 'Remover evento' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    expect(calls.find((c) => c.method === 'DELETE')!.path).toBe('/finance/calendar/events/e1');
  });

  it('when a paid occurrence refuses the removal, offers to end the series', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const detail = 'Este evento tem ocorrências pagas e não pode ser removido. Pode terminar a série.';
    const calls = mockApi(
      routesFor({
        'DELETE /finance/calendar/events/e1': { status: 409, body: { title: 'Conflito', status: 409, detail } },
        'POST /finance/calendar/events/e1/end-series': { body: {} },
      }),
    );
    renderWithClient(<CalendarPage me={ME} />);
    await openDetail();
    fireEvent.click(screen.getByRole('button', { name: 'Remover evento' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }));

    expect(await screen.findByText(detail)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Terminar a série' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/calendar/events/e1/end-series')).toBe(true));
  });

  it('is not offered to a member who can only read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    mockApi(routesFor({}));
    renderWithClient(<CalendarPage me={{ ...ME, readOnly: true }} />);
    await openDetail();
    expect(screen.queryByRole('button', { name: 'Remover evento' })).toBeNull();
  });
});

// The calendar answers with no events: only the page header is under test here.
function stubEmptyCalendar() {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ from: '', to: '', today: '', items: [] }), { status: 200 }))),
  );
}

describe('CalendarPage shows "Novo evento" only to people who may write (#152)', () => {
  it('hides it from a read-only member', () => {
    stubEmptyCalendar();
    renderWithClient(<CalendarPage me={{ ...ME, readOnly: true }} />);
    expect(screen.queryByRole('button', { name: 'Novo evento' })).toBeNull();
  });

  it('still shows it to a member who may write', () => {
    stubEmptyCalendar();
    renderWithClient(<CalendarPage me={{ ...ME, readOnly: false }} />);
    expect(screen.getByRole('button', { name: 'Novo evento' })).toBeTruthy();
  });
});

const TODAY = new Date().toISOString().slice(0, 10);
const manualEvent = {
  id: 'e1',
  source: 'MANUAL',
  date: TODAY,
  title: 'Pagamento sintético',
  detail: null,
  status: 'PENDING',
  direction: 'OUT',
  amount: '10.00',
  outstanding: '10.00',
  currency: 'EUR',
  countsInTotal: true,
  personId: null,
  link: '',
  manual: { eventId: 'm1', nominalDate: TODAY, recurring: false, kind: 'PAYMENT' },
};

function stubCalendarWithOneEvent() {
  const body = { from: TODAY, to: TODAY, today: TODAY, timezone: 'Europe/Lisbon', events: [manualEvent], totalsByCurrency: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const answer = String(url).includes('/finance/calendar') ? body : [];
      return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
    }),
  );
}

describe('the event detail shows its actions only to people who may write (#152)', () => {
  it('hides marking, reopening, cancelling and editing from a read-only member', async () => {
    stubCalendarWithOneEvent();
    renderWithClient(<CalendarPage me={{ ...ME, readOnly: true }} />);
    fireEvent.click((await screen.findAllByText('Pagamento sintético'))[0]!);
    await screen
      .findByRole('region', { name: /Detalhe: Pagamento sintético/ })
      .catch(() => screen.findByLabelText(/Detalhe: Pagamento sintético/));
    expect(screen.queryByRole('button', { name: 'Marcar como concluído' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mover' })).toBeNull();
  });
});

describe('an expected charge offers matching only to people who may write (#152)', () => {
  it('hides the matching control from a read-only member and shows no stray text', async () => {
    const chargeEvent = {
      ...manualEvent,
      id: 'e2',
      source: 'RECURRING',
      title: 'Cobrança sintética',
      manual: null,
      expectedChargeId: 'c1',
    };
    const body = { from: TODAY, to: TODAY, today: TODAY, timezone: 'Europe/Lisbon', events: [chargeEvent], totalsByCurrency: [] };
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const answer = String(url).includes('/finance/calendar') ? body : [];
        return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
      }),
    );
    renderWithClient(<CalendarPage me={{ ...ME, readOnly: true }} />);
    fireEvent.click((await screen.findAllByText('Cobrança sintética'))[0]!);
    await screen.findByText('Ir para a origem');
    expect(screen.queryByLabelText('Já foi pago? Escolha o movimento')).toBeNull();
    expect(screen.queryByText(/writable &&/)).toBeNull();
  });
});

describe('calendar event form takes the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Novo evento»', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    mockApi({
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: response },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: response },
      'GET /people': { body: [] },
    });
    renderWithClient(<CalendarPage me={ME} />);
    const trigger = await screen.findByRole('button', { name: 'Novo evento' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Novo evento' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});

describe('the twelve-month projection (issue #2)', () => {
  it('shows the commitments per month and currency, without adding currencies together', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
    const projection = {
      rows: [
        {
          month: '2026-11',
          currency: 'EUR',
          personId: null,
          accountId: 'a1',
          categoryId: null,
          contractId: null,
          planned: '120.000000',
          committed: '120.000000',
          realized: '0.000000',
          withoutAmount: 1,
          forecastCount: 2,
        },
      ],
    };
    mockApi({
      'GET /finance/calendar?from=2026-11-01&to=2026-11-30': { body: response },
      'GET /finance/calendar?from=2025-12-21&to=2027-01-25': { body: response },
      'GET /finance/calendar/projection?from=2026-11-01&to=2027-10-31': { body: projection },
      'GET /people': { body: [] },
      'GET /finance/accounts': {
        body: [{ id: 'a1', name: 'Cartão Ficticio', currency: 'EUR', status: 'ACTIVE', kind: 'LIABILITY', type: 'CREDIT_CARD' }],
      },
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/contracts': { body: [] },
    });
    renderWithClient(<CalendarPage me={ME} />);

    const section = await screen.findByRole('region', { name: 'Compromissos dos próximos 12 meses' });
    expect(await within(section).findByRole('cell', { name: 'Cartão Ficticio' })).toBeTruthy();
    expect(within(section).getByRole('cell', { name: 'novembro de 2026' })).toBeTruthy();
    // Nine columns do not fit a phone: the table becomes a labelled list there.
    const table = within(section).getByRole('table');
    expect(table.classList.contains('table--stack')).toBe(true);
    expect(within(section).getByRole('cell', { name: 'novembro de 2026' }).getAttribute('data-label')).toBe('Mês');
    expect(within(section).getByText(/1 sem valor/)).toBeTruthy();
  });
});

// The server refuses a receipt for an expense charge (and the reverse) when the rule has a category.
describe('matching a charge offers only movements the server accepts', () => {
  const movement = (id: string, kind: 'INCOME' | 'EXPENSE', description: string) => ({
    id,
    kind,
    description,
    date: TODAY,
    amount: '10.000000',
    currency: manualEvent.currency ?? 'EUR',
    status: 'CONFIRMED',
    reversalOfId: null,
  });

  const openMatch = async (extra: Record<string, unknown>) => {
    const chargeEvent = {
      ...manualEvent,
      id: 'e3',
      source: 'RECURRING',
      title: 'Cobrança sintética',
      manual: null,
      expectedChargeId: 'c1',
      currency: 'EUR',
      direction: 'OUT',
      ...extra,
    };
    const body = { from: TODAY, to: TODAY, today: TODAY, timezone: 'Europe/Lisbon', events: [chargeEvent], totalsByCurrency: [] };
    const items = [movement('t1', 'EXPENSE', 'Pagamento sintético'), movement('t2', 'INCOME', 'Salário sintético')];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const u = String(url);
        const answer = u.includes('/finance/transactions') ? { items, nextCursor: null } : u.includes('/finance/calendar?') ? body : [];
        return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
      }),
    );
    renderWithClient(<CalendarPage me={ME} />);
    fireEvent.click((await screen.findAllByText('Cobrança sintética'))[0]!);
    const select = await screen.findByLabelText('Já foi pago? Escolha o movimento');
    await waitFor(() => expect(select.textContent).toContain('Pagamento sintético'));
    return select;
  };

  it('leaves receipts out of an expense charge', async () => {
    const select = await openMatch({ categoryId: 'cat-expense', direction: 'OUT' });
    expect(select.textContent).not.toContain('Salário sintético');
  });

  it('offers both kinds for a rule without a category, which accepts either', async () => {
    const select = await openMatch({ categoryId: null });
    expect(select.textContent).toContain('Salário sintético');
  });
});
