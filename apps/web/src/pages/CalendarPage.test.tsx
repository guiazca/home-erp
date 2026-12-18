// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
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
