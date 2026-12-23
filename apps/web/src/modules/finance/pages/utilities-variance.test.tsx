// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BillVariance } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bill = (id: string, month: string, total: string) => ({
  id,
  periodStart: `2026-${month}-01`,
  periodEnd: `2026-${month}-28`,
  totalAmount: total,
  currency: 'EUR',
  consumption: '100',
  consumptionUnit: 'kWh',
});

const comparison = (over: Partial<BillVariance>): BillVariance => ({
  totalDelta: '30.000000',
  totalDeltaPercent: '150.00',
  consumptionDelta: '0.000000',
  consumptionDeltaPercent: '0.00',
  consumptionEffect: null,
  priceEffect: null,
  taxEffect: null,
  unexplained: null,
  narrative: 'A fatura subiu.',
  limitations: [],
  current: bill('b2', '10', '50.000000'),
  previous: bill('b1', '09', '20.000000'),
  ...over,
});

async function compare(body: BillVariance) {
  mockApi({
    'GET /finance/providers': {
      body: [
        { id: 'p1', name: 'Luz', serviceType: 'electricity', country: null, notes: null, isActive: true, contractCount: 0, billCount: 2 },
      ],
    },
    'GET /finance/bills/history/p1': {
      body: [bill('b1', '09', '20.000000'), bill('b2', '10', '50.000000')].map((b) => ({
        ...b,
        averageUnitPrice: null,
        lineCount: 0,
        pendingSettlement: '0.000000',
        hasSettlement: false,
      })),
    },
    'GET /finance/bills/b2/variance': { body },
  });
  renderWithClient(<UtilitiesPage me={ME} />);
  fireEvent.change(await screen.findByLabelText('Fatura'), { target: { value: 'b2' } });
  await screen.findByText(body.narrative);
}

describe('bill comparison without a breakdown (DOM-008)', () => {
  it('says there is no breakdown', async () => {
    await compare(comparison({}));
    expect(screen.getByText('Sem decomposição')).toBeTruthy();
    expect(screen.queryByText('De onde veio a diferença de custo')).toBeNull();
  });

  it('keeps the breakdown when there is one', async () => {
    await compare(comparison({ consumptionEffect: '0.000000', priceEffect: '30.000000', taxEffect: '0.000000', unexplained: '0.000000' }));
    expect(screen.getByText('De onde veio a diferença de custo')).toBeTruthy();
    expect(screen.queryByText('Sem decomposição')).toBeNull();
  });

  it('says nothing about a breakdown when there is no previous bill', async () => {
    await compare(comparison({ previous: null }));
    expect(screen.queryByText('Sem decomposição')).toBeNull();
  });

  it('shows a one-off charge as not attributed, not as a tariff change (#148)', async () => {
    await compare(
      comparison({
        totalDelta: '25.000000',
        consumptionEffect: '0.000000',
        priceEffect: '0.000000',
        taxEffect: '0.000000',
        unexplained: '25.000000',
        narrative: 'Nem o consumo nem a tarifa mudaram.',
      }),
    );
    expect(screen.getByText('Não atribuído')).toBeTruthy();
    expect(screen.getByText('Não atribuído').closest('tr')!.textContent).toMatch(/25,00/);
    expect(screen.queryByText('Sem decomposição')).toBeNull();
  });

  it('does not attribute the change to consumption when there are no meter readings (#148)', async () => {
    await compare(
      comparison({
        totalDelta: '25.000000',
        consumptionEffect: null,
        priceEffect: null,
        taxEffect: '0.000000',
        unexplained: '25.000000',
        narrative: 'Não é possível dizer se a causa foi o consumo ou a tarifa: a fatura não traz leituras de contador.',
        limitations: ['Sem leituras de consumo: só é possível comparar valores, não separar preço de consumo.'],
      }),
    );
    expect(screen.queryByText('Por consumo (a preço constante)')).toBeNull();
    expect(screen.queryByText('Por preço unitário (a consumo constante)')).toBeNull();
    expect(screen.getByText('Não atribuído')).toBeTruthy();
    expect(screen.getByText(/não traz leituras de contador/)).toBeTruthy();
  });
});

describe('variance percentages read with the decimal comma (regression)', () => {
  it('shows the total and consumption percentages as text, not with a decimal point', async () => {
    await compare(comparison({ totalDeltaPercent: '150.00', consumptionDeltaPercent: '12.50', consumptionDelta: '12.500000' }));
    const text = document.body.textContent ?? '';
    expect(text).toMatch(/150,0\s?%/);
    expect(text).toMatch(/12,5\s?%/);
    expect(text).not.toMatch(/\d\.\d\d%/);
  });
});
