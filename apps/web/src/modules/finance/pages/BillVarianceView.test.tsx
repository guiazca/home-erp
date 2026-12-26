// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { VarianceView } from './BillVarianceView';
import type { BillVariance } from '../../../lib/api';

afterEach(cleanup);

const bill = (totalAmount: string): NonNullable<BillVariance['current']> => ({
  id: 'b1',
  totalAmount,
  currency: 'BRL',
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  consumption: null,
  consumptionUnit: null,
});

const variance = (previous: string, percent: string): BillVariance => ({
  totalDelta: '30.000000',
  totalDeltaPercent: percent,
  consumptionEffect: null,
  priceEffect: null,
  taxEffect: null,
  unexplained: null,
  consumptionDelta: null,
  consumptionDeltaPercent: null,
  narrative: 'Comparação fictícia.',
  limitations: [],
  previous: bill(previous),
  current: bill('30.000000'),
});

describe('the comparison of two bills', () => {
  it('gives no percentage for a change from zero', () => {
    render(<VarianceView v={variance('0.000000', '0.00')} locale="pt-PT" baseCurrency="EUR" />);
    expect(screen.getAllByRole('cell', { name: /30,00/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/%/)).toBeNull();
  });

  it('gives the percentage when there was a previous amount', () => {
    render(<VarianceView v={variance('20.000000', '50.00')} locale="pt-PT" baseCurrency="EUR" />);
    expect(screen.getByRole('cell', { name: /\(50/ })).toBeTruthy();
  });
});
