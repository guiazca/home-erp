// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { AnnualReportPage } from './AnnualReportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { todayIso } from '../../../lib/format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AnnualReportPage year field (UI-017)', () => {
  it('lets the user type a year digit by digit', () => {
    mockApi({});
    renderWithClient(<AnnualReportPage me={ME} />);
    const input = screen.getByLabelText<HTMLInputElement>('Ano');

    // Clearing and typing "2027" one digit at a time passes through values below 2000.
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '2' } });
    expect(input.value).toBe('2');
    fireEvent.change(input, { target: { value: '20' } });
    fireEvent.change(input, { target: { value: '202' } });
    expect(input.value).toBe('202');
    fireEvent.change(input, { target: { value: '2027' } });
    expect(input.value).toBe('2027');
  });

  it('puts the year back to the one on the report when a half-typed year is left', () => {
    mockApi({});
    renderWithClient(<AnnualReportPage me={ME} />);
    const input = screen.getByLabelText<HTMLInputElement>('Ano');
    const current = todayIso().slice(0, 4);

    fireEvent.change(input, { target: { value: '202' } });
    fireEvent.blur(input);

    // The field must not keep showing a year that the report does not show.
    expect(input.value).toBe(current);
  });
});

describe('AnnualReportPage views (issue #7)', () => {
  it('asks the server for the year of the chosen currency', async () => {
    const year = todayIso().slice(0, 4);
    const path = `/finance/reports/annual?year=${year}&currency=BRL`;
    const calls = mockApi({
      [`GET ${path}`]: {
        body: {
          baseCurrency: 'EUR',
          year: Number(year),
          byCurrency: [],
          unconverted: [],
          months: [],
          ratesUsed: [],
          conversionPolicy: 'x',
        },
      },
      [`GET /finance/reports/annual?year=${year}`]: {
        body: {
          baseCurrency: 'EUR',
          year: Number(year),
          byCurrency: [],
          unconverted: [],
          months: [],
          ratesUsed: [],
          conversionPolicy: 'x',
        },
      },
      'GET /finance/accounts': {
        body: [{ id: 'a1', name: 'Conta Ficticia', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', status: 'ACTIVE' }],
      },
      'GET /finance/categories/flat': { body: [] },
    });
    renderWithClient(<AnnualReportPage me={ME} />);

    await screen.findByRole('option', { name: 'Conta Ficticia' });
    fireEvent.change(await screen.findByLabelText('Moeda'), { target: { value: 'BRL' } });

    await waitFor(() => expect(calls.some((c) => c.path === path)).toBe(true));
  });
});
