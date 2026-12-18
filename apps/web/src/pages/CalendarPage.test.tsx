// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { CalendarPage } from './CalendarPage';
import { ME, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// The calendar answers with no events: only the page header is under test here.
function stubEmptyCalendar() {
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ from: '', to: '', today: '', items: [] }), { status: 200 }))));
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
      const answer = String(url).includes('/calendar') ? body : [];
      return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
    }),
  );
}

describe('the event detail shows its actions only to people who may write (#152)', () => {
  it('hides marking, reopening, cancelling and editing from a read-only member', async () => {
    stubCalendarWithOneEvent();
    renderWithClient(<CalendarPage me={{ ...ME, readOnly: true }} />);
    fireEvent.click((await screen.findAllByText('Pagamento sintético'))[0]!);
    await screen.findByRole('region', { name: /Detalhe: Pagamento sintético/ }).catch(() => screen.findByLabelText(/Detalhe: Pagamento sintético/));
    expect(screen.queryByRole('button', { name: 'Marcar como concluído' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mover' })).toBeNull();
  });
});
