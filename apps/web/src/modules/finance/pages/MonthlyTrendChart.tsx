import { useTranslation } from 'react-i18next';
import { formatMoney } from '../../../lib/format';

export interface MonthlyTrend {
  /** `YYYY-MM`, oldest first. */
  month: string;
  byCurrency: Array<{ currency: string; income: string; expense: string }>;
}

const WIDTH = 640;
const HEIGHT = 240;
const PAD_LEFT = 56;
/** Width of one character of an 11px tick label, and its gap to the axis. */
const TICK_CHAR_WIDTH = 6.5;
const TICK_GAP = 6;
const PAD_RIGHT = 12;
const PAD_TOP = 12;
const PAD_BOTTOM = 28;

/** Top of the scale: the next power of ten, a whole number, so the label needs no rounding. */
function plotCeiling(max: number): number {
  if (max <= 0) return 1;
  return 10 ** Math.ceil(Math.log10(max));
}

/**
 * Only the bar height: a relative position on the scale. The amount itself stays as decimal
 * text everywhere it is shown or summed.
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
 * Receitas e despesas dos últimos meses, uma figura por moeda: EUR e BRL nunca se somam.
 * Escala única a partir de zero. Tabela alternativa com todos os valores.
 * Os valores monetários chegam como texto da API; `Number` só serve para a altura das barras.
 */
export function MonthlyTrendChart({ months, locale }: { months: MonthlyTrend[]; locale: string }) {
  const { t } = useTranslation('dashboard');
  const currencies = [...new Set(months.flatMap((m) => m.byCurrency.map((c) => c.currency)))].sort();

  if (currencies.length === 0) return <p className="empty small">{t('trend.empty')}</p>;

  return (
    <div className="trend">
      <div className="trend__legend">
        <span className="trend__key">
          <span className="trend__swatch trend__swatch--income" /> {t('trend.income')}
        </span>
        <span className="trend__key">
          <span className="trend__swatch trend__swatch--expense" /> {t('trend.expense')}
        </span>
      </div>

      {currencies.map((currency) => {
        const rows = months.map((m) => {
          const found = m.byCurrency.find((c) => c.currency === currency);
          return { month: m.month, income: found?.income ?? '0', expense: found?.expense ?? '0' };
        });
        const max = Math.max(0, ...rows.flatMap((r) => [plotValue(r.income), plotValue(r.expense)]));
        const ceiling = plotCeiling(max);
        const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
        // The axis moves right when the top value has a longer label than the usual room for it.
        const padLeft = Math.max(PAD_LEFT, formatMoney(String(ceiling), currency, locale).length * TICK_CHAR_WIDTH + TICK_GAP);
        const plotWidth = WIDTH - padLeft - PAD_RIGHT;
        const groupWidth = plotWidth / rows.length;
        const barWidth = Math.min(22, groupWidth * 0.33);
        const y = (value: number) => PAD_TOP + plotHeight - (value / ceiling) * plotHeight;
        const ticks = [0, ceiling];
        const summary = t('trend.summary', {
          currency,
          from: monthLabel(rows[0]!.month, locale),
          to: monthLabel(rows[rows.length - 1]!.month, locale),
        });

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
              {rows.map((row, index) => {
                const groupX = padLeft + index * groupWidth + (groupWidth - barWidth * 2 - 2) / 2;
                const label = monthLabel(row.month, locale);
                const incomeValue = plotValue(row.income);
                const expenseValue = plotValue(row.expense);
                return (
                  <g key={row.month}>
                    <rect
                      className="trend__bar trend__bar--income"
                      x={groupX}
                      y={y(incomeValue)}
                      width={barWidth}
                      height={Math.max(0, y(0) - y(incomeValue))}
                      rx={2}
                    >
                      <title>
                        {t('trend.tooltip', { month: label, kind: t('trend.income'), amount: formatMoney(row.income, currency, locale) })}
                      </title>
                    </rect>
                    <rect
                      className="trend__bar trend__bar--expense"
                      x={groupX + barWidth + 2}
                      y={y(expenseValue)}
                      width={barWidth}
                      height={Math.max(0, y(0) - y(expenseValue))}
                      rx={2}
                    >
                      <title>
                        {t('trend.tooltip', { month: label, kind: t('trend.expense'), amount: formatMoney(row.expense, currency, locale) })}
                      </title>
                    </rect>
                    <text className="trend__tick" x={padLeft + index * groupWidth + groupWidth / 2} y={HEIGHT - 8} textAnchor="middle">
                      {label}
                    </text>
                  </g>
                );
              })}
            </svg>

            <details className="trend__table-toggle">
              <summary className="small">{t('trend.showValues')}</summary>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('trend.month')}</th>
                      <th className="num">{t('trend.income')}</th>
                      <th className="num">{t('trend.expense')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.month}>
                        <td>{monthLabel(row.month, locale)}</td>
                        <td className="num">{formatMoney(row.income, currency, locale)}</td>
                        <td className="num">{formatMoney(row.expense, currency, locale)}</td>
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
