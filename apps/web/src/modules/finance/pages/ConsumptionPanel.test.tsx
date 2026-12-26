// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { ConsumptionPanel } from './ConsumptionPanel';
import { mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bill = (over: Record<string, unknown>) => ({
  id: 'b1',
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  periodDays: 31,
  consumption: null,
  unit: null,
  dailyConsumption: null,
  readingKind: null,
  taxAmount: null,
  unitPriceNet: null,
  currency: 'EUR',
  ...over,
});

const series = (over: Record<string, unknown> = {}) => ({
  truncated: false,
  bills: [],
  years: [],
  comparisons: [],
  ...over,
});

const render = (body: unknown, status = 200) => {
  mockApi({ 'GET /finance/bills/consumption/p1': { status, body } });
  return renderWithClient(<ConsumptionPanel providerId="p1" locale="pt-PT" baseCurrency="EUR" />);
};

describe('consumption panel: nothing to show when no bill has been registered', () => {
  it('renders nothing for a supplier without bills', async () => {
    const { container } = render(series());

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container.querySelector('section')).toBeNull();
  });

  it('shows the server reason when the series cannot be read', async () => {
    render({ title: 'Erro', status: 500, detail: 'Série indisponível fictícia.' }, 500);

    expect(await screen.findByText('Série indisponível fictícia.')).toBeTruthy();
  });
});

describe('consumption panel: a truncated history says so', () => {
  it('warns that only the oldest bills fit the reading limit', async () => {
    render(series({ truncated: true, bills: [bill({ id: 'b1' })] }));

    expect((await screen.findByText(/Mostram-se só as faturas mais antigas/)).textContent).toContain('limite de leitura');
  });
});

describe('consumption panel: each bill shows its consumption and how it was read', () => {
  it('shows real and estimated readings, and dashes where a value is missing', async () => {
    render(
      series({
        bills: [
          bill({
            id: 'b1',
            consumption: '120.00',
            unit: 'kWh',
            dailyConsumption: '3.87',
            readingKind: 'ACTUAL',
            taxAmount: '6.10',
            unitPriceNet: '0.18',
          }),
          bill({ id: 'b2', periodStart: '2026-02-01', periodEnd: '2026-02-28', periodDays: 28, readingKind: 'ESTIMATED' }),
          bill({ id: 'b3', periodStart: '2026-03-01', periodEnd: '2026-03-31', readingKind: null }),
        ],
      }),
    );

    expect(await screen.findByText('Real')).toBeTruthy();
    expect(screen.getByText('Estimada')).toBeTruthy();
    expect(screen.getByText('Desconhecida')).toBeTruthy();
    expect(screen.getByText('120 kWh')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('consumption panel: a day-to-day change is stated only when it is conclusive', () => {
  it('states the percentage when the two readings are real, and the reason otherwise', async () => {
    render(
      series({
        bills: [bill({ id: 'b1' }), bill({ id: 'b2', periodEnd: '2026-02-28' })],
        comparisons: [
          { fromBillId: 'b1', toBillId: 'b2', conclusive: true, dailyChangePercent: '12.5', reason: null },
          { fromBillId: 'b1', toBillId: 'b2', conclusive: false, dailyChangePercent: null, reason: 'Leitura estimada fictícia.' },
        ],
      }),
    );

    expect(await screen.findByText(/12,5 % por dia/)).toBeTruthy();
    expect(screen.getByText(/Leitura estimada fictícia\./)).toBeTruthy();
  });
});

describe('consumption panel: the yearly view says when a year is partial', () => {
  it('marks a year that is not fully covered and shows a dash for a missing unit', async () => {
    render(
      series({
        bills: [bill({ id: 'b1' })],
        years: [
          {
            year: 2026,
            unit: null,
            bills: 2,
            coveredDays: 59,
            consumption: '200.00',
            amount: '40.00',
            actualBills: 1,
            estimatedBills: 1,
            unknownBills: 0,
          },
        ],
      }),
    );

    expect(await screen.findByText('(parcial)')).toBeTruthy();
    expect(screen.getByText('1 / 1 / 0')).toBeTruthy();
  });
});

describe('consumption panel: a year is complete when it covers all its days (WEB-04-16)', () => {
  const yearWith = (year: number, coveredDays: number) => ({
    year,
    unit: 'kWh',
    bills: 12,
    coveredDays,
    consumption: '200.00',
    amount: '40.00',
    actualBills: 12,
    estimatedBills: 0,
    unknownBills: 0,
  });

  it('does not mark a full leap year (366 days) as partial', async () => {
    render(series({ bills: [bill({ id: 'b1' })], years: [yearWith(2024, 366)] }));

    expect(await screen.findByText('366')).toBeTruthy();
    expect(screen.queryByText('(parcial)')).toBeNull();
  });

  it('does not mark a full common year (365 days) as partial', async () => {
    render(series({ bills: [bill({ id: 'b1' })], years: [yearWith(2025, 365)] }));

    expect(await screen.findByText('365')).toBeTruthy();
    expect(screen.queryByText('(parcial)')).toBeNull();
  });

  it('marks a leap year that misses one day as partial', async () => {
    render(series({ bills: [bill({ id: 'b1' })], years: [yearWith(2024, 365)] }));

    expect(await screen.findByText('(parcial)')).toBeTruthy();
  });
});
