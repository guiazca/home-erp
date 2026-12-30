import { useTranslation } from 'react-i18next';
import type { PriceObservation, TrackedItemView } from './api';

const PADDING = 8;

/** Position on the canvas only: never an amount. Money stays a decimal string everywhere else. */
// eslint-disable-next-line no-restricted-syntax -- escala do gráfico (posição em píxeis), não é montante
const canvasValue = (decimal: string): number => Number(decimal);

export interface ChartPoint {
  x: number;
  y: number;
  /** Original decimal string from the API: only the pixel position is computed from it. */
  price: string;
  checkedAt: string;
}

export interface ChartGeometry {
  points: ChartPoint[];
  min: string | null;
  max: string | null;
  /** Canvas y of the target price on the same scale, or null without a target. */
  targetY: number | null;
}

/**
 * Pixel positions for the history, chronological from left to right. Prices stay as the
 * API's decimal strings; `Number` is used only to place points on the SVG canvas, never to
 * compute an amount. Observations are expected in chronological order, as the API sends them.
 */
export function chartGeometry(
  observations: PriceObservation[],
  width: number,
  height: number,
  targetPrice: string | null = null,
): ChartGeometry {
  if (observations.length === 0) return { points: [], min: null, max: null, targetY: null };

  const values = observations.map((o) => canvasValue(o.price));
  const withTarget = targetPrice === null ? values : [...values, canvasValue(targetPrice)];
  const lo = Math.min(...withTarget);
  const hi = Math.max(...withTarget);
  const innerW = width - PADDING * 2;
  const innerH = height - PADDING * 2;

  const yFor = (value: number) => (hi === lo ? height / 2 : PADDING + ((hi - value) / (hi - lo)) * innerH);
  const xFor = (index: number) => (observations.length === 1 ? width / 2 : PADDING + (index / (observations.length - 1)) * innerW);

  const points = observations.map((o, index) => ({
    x: xFor(index),
    y: yFor(canvasValue(o.price)),
    price: o.price,
    checkedAt: o.checkedAt,
  }));

  const minObs = observations.reduce((a, b) => (canvasValue(b.price) < canvasValue(a.price) ? b : a));
  const maxObs = observations.reduce((a, b) => (canvasValue(b.price) > canvasValue(a.price) ? b : a));
  return {
    points,
    min: minObs.price,
    max: maxObs.price,
    targetY: targetPrice === null ? null : yFor(canvasValue(targetPrice)),
  };
}

const WIDTH = 320;
const HEIGHT = 120;

/** Line chart of the price history, with the target price as a dashed reference line. */
export function PriceChart({
  observations,
  targetPrice,
  label,
}: {
  observations: PriceObservation[];
  targetPrice: string | null;
  label: string;
}) {
  if (observations.length === 0) return null;

  const { points, targetY } = chartGeometry(observations, WIDTH, HEIGHT, targetPrice);

  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" className="price-chart">
      {targetY !== null && (
        <line
          data-testid="target-line"
          x1={PADDING}
          x2={WIDTH - PADDING}
          y1={targetY}
          y2={targetY}
          stroke="currentColor"
          strokeDasharray="4 4"
          opacity={0.6}
        />
      )}
      {points.length > 1 && (
        <polyline fill="none" stroke="currentColor" strokeWidth={2} points={points.map((p) => `${p.x},${p.y}`).join(' ')} />
      )}
      {points.map((p) => (
        <circle key={p.checkedAt} cx={p.x} cy={p.y} r={3} fill="currentColor" />
      ))}
    </svg>
  );
}

/** One chart per currency: amounts in different currencies never share a scale. */
export function PriceCharts({ observations, item }: { observations: PriceObservation[]; item: TrackedItemView }) {
  const { t } = useTranslation('priceTracking');
  const currencies = [...new Set(observations.map((o) => o.currency))];
  return currencies.map((currency) => {
    const label = currencies.length > 1 ? t('chartLabelIn', { currency }) : t('chartLabel');
    return (
      <div key={currency}>
        {currencies.length > 1 && <p className="muted small">{label}</p>}
        <PriceChart
          observations={observations.filter((o) => o.currency === currency)}
          targetPrice={item.targetCurrency === currency ? item.targetPrice : null}
          label={label}
        />
      </div>
    );
  });
}
