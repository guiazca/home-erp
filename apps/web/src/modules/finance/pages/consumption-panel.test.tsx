// @vitest-environment jsdom
// Consumo normalizado por dia (#285) e o formulário que o alimenta. Dados sintéticos.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

const bill = (id: string, periodStart: string, periodEnd: string, total: string) => ({
  id,
  periodStart,
  periodEnd,
  totalAmount: total,
  currency: 'EUR',
  consumption: '62',
  consumptionUnit: 'm3',
  averageUnitPrice: null,
  lineCount: 3,
  pendingSettlement: '0.000000',
  hasSettlement: false,
});

const series = {
  truncated: false,
  bills: [
    {
      id: 'b1',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      periodDays: 31,
      currency: 'EUR',
      unit: 'm3',
      readingKind: 'ACTUAL',
      totalAmount: '80.000000',
      consumption: '62.000000',
      dailyConsumption: '2.000000',
      dailyAmount: '2.580645',
      taxAmount: '10.000000',
      consumptionCharge: '65.000000',
      unitPriceNet: '1.048387',
    },
    {
      id: 'b2',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      periodDays: 30,
      currency: 'EUR',
      unit: 'm3',
      readingKind: 'ACTUAL',
      totalAmount: '96.000000',
      consumption: '93.000000',
      dailyConsumption: '3.100000',
      dailyAmount: '3.200000',
      taxAmount: '12.000000',
      consumptionCharge: '80.000000',
      unitPriceNet: '0.860215',
    },
    {
      id: 'b3',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      periodDays: 31,
      currency: 'EUR',
      unit: 'm3',
      readingKind: 'ESTIMATED',
      totalAmount: '90.000000',
      consumption: '90.000000',
      dailyConsumption: '2.903226',
      dailyAmount: '2.903226',
      taxAmount: null,
      consumptionCharge: null,
      unitPriceNet: null,
    },
  ],
  years: [
    {
      year: 2026,
      unit: 'm3',
      bills: 3,
      coveredDays: 92,
      consumption: '245.000000',
      amount: '266.000000',
      actualBills: 2,
      estimatedBills: 1,
      unknownBills: 0,
    },
  ],
  comparisons: [
    { fromBillId: 'b1', toBillId: 'b2', unit: 'm3', dailyChangePercent: '55.00', conclusive: true, reason: null },
    {
      fromBillId: 'b2',
      toBillId: 'b3',
      unit: 'm3',
      dailyChangePercent: null,
      conclusive: false,
      reason: 'Leitura estimada: não é possível concluir a variação de consumo.',
    },
  ],
};

function routes(extra: Parameters<typeof mockApi>[0] = {}) {
  return {
    'GET /finance/providers': { body: [{ id: 'p1', name: 'Águas Ficticias', serviceType: 'water', country: 'PT', isActive: true }] },
    'GET /finance/bills/history/p1': {
      body: [bill('b1', '2026-10-01', '2026-10-31', '80.00'), bill('b2', '2026-11-01', '2026-11-30', '96.00')],
    },
    'GET /finance/bills/list/p1?limit=20': { body: { items: [bill('b2', '2026-11-01', '2026-11-30', '96.00')], nextCursor: null } },
    'GET /finance/bills/consumption/p1': { body: series },
    ...extra,
  };
}

describe('consumo por dia (#285)', () => {
  it('shows each bill per day with its reading kind, the conclusive change, the reason when there is none, and the yearly total', async () => {
    mockApi(routes());
    renderWithClient(<UtilitiesPage me={ME} />);

    const section = await screen.findByRole('region', { name: 'Consumo por dia' });
    const table = within(section).getAllByRole('table')[0]!;
    // Two actual bills and one estimated: the reading kind is on every row.
    expect(within(table).getAllByText('Real', { selector: 'span' })).toHaveLength(2);
    expect(within(table).getAllByText('Estimada', { selector: 'span' })).toHaveLength(1);
    // Per day: 62 m3 over 31 days is 2 m3 a day.
    expect(within(section).getByText('2 m3')).toBeTruthy();
    // Concluded change: +55% per day, from two actual readings.
    expect(within(section).getByText(/\+55(,0)? % por dia/)).toBeTruthy();
    // Not concluded: the reason is shown, not a number.
    expect(within(section).getByText(/Leitura estimada: não é possível concluir/)).toBeTruthy();
    // Yearly total, marked partial because 92 days are covered.
    expect(within(section).getByText('(parcial)')).toBeTruthy();
  });

  it('sends the reading kind and the amount lines with the bill, and only the lines that were filled', async () => {
    const calls = mockApi(routes({ 'GET /finance/contracts': { body: [] }, 'POST /finance/bills': { status: 201, body: {} } }));
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));

    type('Início do período', '2026-12-01');
    type('Fim do período', '2026-12-31');
    type('Total', '90');
    type('Consumo (opcional)', '90');
    type('Tipo de leitura', 'ESTIMATED');
    type('Impostos (EUR, opcional)', '12');
    fireEvent.submit(screen.getByRole('button', { name: 'Registar fatura' }).closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/bills')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/bills')!.body as Record<string, unknown>;
    expect(body).toMatchObject({ consumption: '90', readingKind: 'ESTIMATED' });
    expect(body.lines).toEqual([{ description: 'Impostos', lineType: 'TAX', amount: '12' }]);
  });

  it('sends no reading kind when there is no consumption, and no lines when none is filled', async () => {
    const calls = mockApi(routes({ 'GET /finance/contracts': { body: [] }, 'POST /finance/bills': { status: 201, body: {} } }));
    renderWithClient(<UtilitiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));

    type('Início do período', '2026-12-01');
    type('Fim do período', '2026-12-31');
    type('Total', '90');
    type('Tipo de leitura', 'ACTUAL');
    fireEvent.submit(screen.getByRole('button', { name: 'Registar fatura' }).closest('form')!);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/finance/bills')).toBe(true));
    const body = calls.find((c) => c.method === 'POST' && c.path === '/finance/bills')!.body as Record<string, unknown>;
    expect(body.readingKind).toBeUndefined();
    expect(body.lines).toBeUndefined();
  });
});
