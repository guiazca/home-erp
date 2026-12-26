// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventForm } from './CalendarEventForm';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// FIN-058: the API accepts these two frequencies, and the form had no option for them.
describe('the frequency of a manual event', () => {
  it.each([
    ['BIWEEKLY', 'Quinzenal'],
    ['BIMONTHLY', 'Bimestral'],
  ])('shows a stored %s event as such', async (frequency, label) => {
    mockApi({
      'GET /finance/calendar/events/ev1': {
        body: {
          title: 'Seguro',
          kind: 'OTHER',
          description: null,
          startDate: '2026-01-10',
          frequency,
          endDate: null,
          amount: null,
          currency: null,
          amountIsEstimate: true,
          personId: null,
          isCancelled: false,
        },
      },
      'GET /people': { body: [] },
    });
    renderWithClient(<EventForm me={ME} eventId="ev1" onDone={() => {}} />);
    const select = await screen.findByLabelText<HTMLSelectElement>('Repetição');
    expect(select.value).toBe(frequency);
    expect(select.selectedOptions[0]?.textContent).toBe(label);
  });
});
