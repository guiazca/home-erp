// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../test-utils';
import type { BillVariance } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bill = (id: string, month: string, total: string) => ({
  id, periodStart: `2026-${month}-01`, periodEnd: `2026-${month}-28`, totalAmount: total, currency: 'EUR', consumption: '100', consumptionUnit: 'kWh',
});

const comparison = (over: Partial<BillVariance>): BillVariance => ({
  totalDelta: '30.000000', totalDeltaPercent: '150.00', consumptionDelta: '0.000000', consumptionDeltaPercent: '0.00',
  consumptionEffect: null, priceEffect: null, taxEffect: null, unexplained: null, narrative: 'A fatura subiu.', limitations: [],
  current: bill('b2', '10', '50.000000'), previous: bill('b1', '09', '20.000000'), ...over,
});

async function compare(body: BillVariance) {
  mockApi({
    'GET /providers': { body: [{ id: 'p1', name: 'Luz', serviceType: 'electricity', country: null, notes: null, isActive: true, contractCount: 0, billCount: 2 }] },
    'GET /bills/history/p1': {
      body: [bill('b1', '09', '20.000000'), bill('b2', '10', '50.000000')].map((b) => ({ ...b, averageUnitPrice: null, lineCount: 0, pendingSettlement: '0.000000', hasSettlement: false })),
    },
    'GET /bills/b2/variance': { body },
  });
  renderWithClient(<UtilitiesPage me={ME} />);
  fireEvent.change(await screen.findByLabelText('Fatura'), { target: { value: 'b2' } });
  await screen.findByText('A fatura subiu.');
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
});
