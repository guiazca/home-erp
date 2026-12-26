import { useTranslation } from 'react-i18next';
import { formatMoney } from '../../../lib/format';
import { axisPadding, TICK_GAP } from './chart-axis';

export interface BalanceTrend {
  /** `YYYY-MM`, oldest first: the balance at the end of that month. */
  month: string;
  byCurrency: Array<{ currency: string; balance: string }>;
}

const WIDTH = 640;
const HEIGHT = 240;
const PAD_RIGHT = 12;
const PAD_TOP = 12;
const PAD_BOTTOM = 28;

/** The next power of ten above `value`, a whole number, so the label needs no rounding. */
function magnitude(value: number): number {
  return value <= 0 ? 0 : 10 ** Math.ceil(Math.log10(value));
}

/**
 * Only the position on the scale: the amount itself stays as decimal text everywhere it is shown.
 */
function plotValue(amount: string): number {
  // eslint-disable-next-line no-restricted-syntax -- posição relativa na escala do gráfico, não um montante
  return Number(amount);
}

function monthLabel(month: string, locale: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(year!, monthNumber! - 1, 1)));
}

/**
 * Saldo de cada conta de ativo no fim de cada mês, uma figura por moeda: saldos em moedas
 * diferentes nunca partilham escala. A escala inclui zero, para que um saldo negativo fique visível.
 * Tabela alternativa com todos os valores.
 */
export function BalanceTrendChart({ months, locale }: { months: BalanceTrend[]; locale: string }) {
  const { t } = useTranslation('dashboard');
  const currencies = [...new Set(months.flatMap((m) => m.byCurrency.map((c) => c.currency)))].sort();

  if (currencies.length === 0) return <p className="empty small">{t('balance.empty')}</p>;

  return (
    <div className="trend">
      {currencies.map((currency) => {
        // A month without a balance in this currency is a gap, never a zero: the account may not exist yet.
        const rows = months.map((m) => ({ month: m.month, balance: m.byCurrency.find((c) => c.currency === currency)?.balance ?? null }));
        const values = rows.flatMap((r) => (r.balance === null ? [] : [plotValue(r.balance)]));
        const high = magnitude(Math.max(0, ...values));
        const low = -magnitude(Math.max(0, -Math.min(0, ...values)));
        const span = high - low || 1;
        const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
        const ticks = [...new Set([high, 0, low])];
        const padLeft = axisPadding(ticks.map((tick) => formatMoney(String(tick), currency, locale)));
        const plotWidth = WIDTH - padLeft - PAD_RIGHT;
        const step = rows.length > 1 ? plotWidth / (rows.length - 1) : 0;
        const y = (value: number) => PAD_TOP + ((high - value) / span) * plotHeight;
        const x = (index: number) => padLeft + (rows.length > 1 ? index * step : plotWidth / 2);
        const summary = t('balance.summary', {
          currency,
          from: monthLabel(rows[0]!.month, locale),
          to: monthLabel(rows[rows.length - 1]!.month, locale),
        });
        const points = rows.flatMap((r, index) => (r.balance === null ? [] : [`${x(index)},${y(plotValue(r.balance))}`])).join(' ');

        return (
          <figure className="trend__figure" key={currency}>
            <figcaption className="small muted">{currency}</figcaption>
            <svg className="trend__svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary}>
              {ticks.map((tick) => (
                <g key={tick}>
                  <line className="trend__grid" x1={padLeft} x2={WIDTH - PAD_RIGHT} y1={y(tick)} y2={y(tick)} />
                  <text className="trend__tick" x={padLeft - TICK_GAP} y={y(tick) + 4} textAnchor="end">
                    {formatMoney(String(tick), currency, locale)}
                  </text>
                </g>
              ))}
              <polyline className="balance__line" points={points} fill="none" />
              {rows.map((row, index) => (
                <g key={row.month}>
                  {row.balance !== null && (
                    <circle className="balance__point" cx={x(index)} cy={y(plotValue(row.balance))} r={4}>
                      <title>
                        {t('trend.tooltip', {
                          month: monthLabel(row.month, locale),
                          kind: t('balance.title'),
                          amount: formatMoney(row.balance, currency, locale),
                        })}
                      </title>
                    </circle>
                  )}
                  <text className="trend__tick" x={x(index)} y={HEIGHT - 8} textAnchor="middle">
                    {monthLabel(row.month, locale)}
                  </text>
                </g>
              ))}
            </svg>

            <details className="trend__table-toggle">
              <summary className="small">{t('trend.showValues')}</summary>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('trend.month')}</th>
                      <th className="num">{t('balance.title')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.month}>
                        <td>{monthLabel(row.month, locale)}</td>
                        <td className="num">{row.balance === null ? '—' : formatMoney(row.balance, currency, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </figure>
        );
      })}
    </div>
  );
}
