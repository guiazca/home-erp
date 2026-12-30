// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PriceChart, PriceCharts, chartGeometry, type ChartPoint } from './PriceChart';
import type { PriceObservation, TrackedItemView } from './api';
import '../../i18n';

afterEach(cleanup);

function obs(over: Partial<PriceObservation>): PriceObservation {
  return {
    id: 'o',
    price: '10.000000',
    currency: 'EUR',
    availability: 'IN_STOCK',
    checkedAt: '2026-12-01T00:00:00.000Z',
    origin: 'fetch',
    ...over,
  };
}

describe('chartGeometry', () => {
  it('returns no points when there are no observations', () => {
    expect(chartGeometry([], 300, 100)).toEqual({ points: [], min: null, max: null, targetY: null });
  });

  it('places the lowest price at the bottom and the highest at the top, in chronological order', () => {
    const geometry = chartGeometry(
      [
        obs({ id: 'a', price: '20.000000', checkedAt: '2026-12-01T00:00:00.000Z' }),
        obs({ id: 'b', price: '10.000000', checkedAt: '2026-12-02T00:00:00.000Z' }),
        obs({ id: 'c', price: '30.000000', checkedAt: '2026-12-03T00:00:00.000Z' }),
      ],
      200,
      100,
    );
    expect(geometry.min).toBe('10.000000');
    expect(geometry.max).toBe('30.000000');
    const [first, second, third] = geometry.points as [ChartPoint, ChartPoint, ChartPoint];
    expect(first.x).toBe(8);
    expect(third.x).toBe(192);
    expect(second.y).toBe(92);
    expect(third.y).toBe(8);
    expect(first.y).toBeCloseTo(50);
  });

  it('centres a single observation and keeps the price as the original decimal string', () => {
    const geometry = chartGeometry([obs({ price: '12.500000' })], 200, 100);
    expect(geometry.points).toHaveLength(1);
    expect(geometry.points[0]?.x).toBe(100);
    expect(geometry.points[0]?.price).toBe('12.500000');
  });

  it('centres a flat history vertically instead of dividing by zero', () => {
    const geometry = chartGeometry(
      [obs({ id: 'a', checkedAt: '2026-12-01T00:00:00.000Z' }), obs({ id: 'b', checkedAt: '2026-12-02T00:00:00.000Z' })],
      200,
      100,
    );
    expect(geometry.points.every((p) => p.y === 50)).toBe(true);
  });
});

describe('PriceChart', () => {
  it('places the target line between the bounds when the target is inside the range', () => {
    const geometry = chartGeometry(
      [obs({ price: '10.000000' }), obs({ price: '30.000000', checkedAt: '2026-12-02T00:00:00.000Z' })],
      200,
      100,
      '20.000000',
    );
    expect(geometry.targetY).toBeCloseTo(50);
  });

  it('widens the scale so a target below every observation is still visible', () => {
    const geometry = chartGeometry([obs({ price: '20.000000' })], 200, 100, '5.000000');
    expect(geometry.targetY).toBeGreaterThan(50);
    expect(geometry.targetY).toBeLessThanOrEqual(92);
  });

  it('renders an accessible SVG with one point per observation', () => {
    render(
      <PriceChart
        observations={[
          obs({ id: 'a', price: '20.000000', checkedAt: '2026-12-01T00:00:00.000Z' }),
          obs({ id: 'b', price: '10.000000', checkedAt: '2026-12-02T00:00:00.000Z' }),
        ]}
        targetPrice="15.000000"
        label="Evolução do preço"
      />,
    );
    const svg = screen.getByRole('img', { name: 'Evolução do preço' });
    expect(svg.querySelectorAll('circle')).toHaveLength(2);
    expect(svg.querySelector('polyline')).not.toBeNull();
    expect(svg.querySelector('[data-testid="target-line"]')).not.toBeNull();
  });

  it('omits the target line when there is no target price', () => {
    render(<PriceChart observations={[obs({})]} targetPrice={null} label="Evolução" />);
    expect(screen.queryByTestId('target-line')).toBeNull();
  });

  it('renders nothing for an empty history', () => {
    const { container } = render(<PriceChart observations={[]} targetPrice={null} label="Evolução" />);
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('PriceCharts', () => {
  it('draws one chart per currency, with the target only on its own', () => {
    const item = { targetPrice: '12', targetCurrency: 'EUR' } as TrackedItemView;
    render(<PriceCharts observations={[obs({ id: 'a' }), obs({ id: 'b', currency: 'USD' })]} item={item} />);

    expect(screen.getAllByRole('img').map((chart) => chart.getAttribute('aria-label'))).toEqual([
      'Evolução do preço em EUR',
      'Evolução do preço em USD',
    ]);
    expect(screen.getAllByTestId('target-line')).toHaveLength(1);
  });
});
