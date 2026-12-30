import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type ConsumptionBill, type ConsumptionSeries } from '../../../lib/api';
import { formatDate, formatDecimal, formatMoney, formatQuantity } from '../../../lib/format';
import { QueryState } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Consumo normalizado por dia de um fornecedor (issue #285).
 *
 * Mostra quanto se consumiu por dia, não só o total de cada fatura, e se a leitura
 * era real ou estimada. Uma variação só é dita quando as duas leituras são reais.
 * Os valores vêm da API; a interface só os formata e não calcula nenhum total.
 */

function percent(value: string, locale: string): string {
  return `${formatDecimal(value, locale, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })} %`;
}

/** Days in a Gregorian year: a year is complete when its covered days reach this. */
function daysInYear(year: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 366 : 365;
}

export function ConsumptionPanel({ providerId, locale, baseCurrency }: { providerId: string; locale: string; baseCurrency: string }) {
  const { t } = useTranslation('consumption');
  const series = useQuery<ConsumptionSeries>({
    queryKey: queryKeys.billConsumption.ofProvider(providerId),
    queryFn: () => api.get<ConsumptionSeries>(`/finance/bills/consumption/${providerId}`),
  });

  if (!series.data) return <QueryState query={series}>{() => null}</QueryState>;
  const data = series.data;
  if (data.bills.length === 0) return null;

  const readingLabel = (kind: string | null) =>
    kind === 'ACTUAL' ? t('reading.actual') : kind === 'ESTIMATED' ? t('reading.estimated') : t('reading.unknown');

  const byId = new Map<string, ConsumptionBill>(data.bills.map((b) => [b.id, b]));
  const periodOf = (id: string) => {
    const b = byId.get(id);
    return b ? formatDate(b.periodEnd, locale) : '—';
  };

  return (
    <section className="consumo-section" aria-labelledby="consumption-title">
      <h2 id="consumption-title">{t('title')}</h2>
      <p className="small muted">{t('intro')}</p>
      {data.truncated && (
        <div className="alert alert--warning" role="status">
          {t('truncated')}
        </div>
      )}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('columns.period')}</th>
              <th className="num">{t('columns.days')}</th>
              <th className="num">{t('columns.consumption')}</th>
              <th className="num">{t('columns.dailyConsumption')}</th>
              <th>{t('columns.reading')}</th>
              <th className="num">{t('columns.taxes')}</th>
              <th className="num">{t('columns.unitPriceNet')}</th>
            </tr>
          </thead>
          <tbody>
            {data.bills.map((b) => (
              <tr key={b.id}>
                <td>{t('periodRange', { start: formatDate(b.periodStart, locale), end: formatDate(b.periodEnd, locale) })}</td>
                <td className="num">{b.periodDays}</td>
                <td className="num">{b.consumption ? `${formatQuantity(b.consumption, locale)} ${b.unit ?? ''}` : '—'}</td>
                <td className="num">{b.dailyConsumption ? `${formatQuantity(b.dailyConsumption, locale)} ${b.unit ?? ''}` : '—'}</td>
                <td>
                  <span className={`badge ${b.readingKind === 'ACTUAL' ? 'badge--positive' : 'badge--warning'}`}>
                    {readingLabel(b.readingKind)}
                  </span>
                </td>
                <td className="num">{b.taxAmount ? formatMoney(b.taxAmount, b.currency, locale) : '—'}</td>
                <td className="num">{b.unitPriceNet ? formatMoney(b.unitPriceNet, b.currency, locale) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.comparisons.length > 0 && (
        <>
          <h3 className="consumo-subtitle">{t('dailyVariation.title')}</h3>
          <ul className="stack small">
            {data.comparisons.map((c) => (
              <li key={`${c.fromBillId}-${c.toBillId}`}>
                {c.conclusive && c.dailyChangePercent !== null
                  ? t('dailyVariation.conclusive', {
                      from: periodOf(c.fromBillId),
                      to: periodOf(c.toBillId),
                      percent: percent(c.dailyChangePercent, locale),
                    })
                  : t('dailyVariation.inconclusive', {
                      from: periodOf(c.fromBillId),
                      to: periodOf(c.toBillId),
                      reason: c.reason ?? '',
                    })}
              </li>
            ))}
          </ul>
        </>
      )}

      {data.years.length > 0 && (
        <>
          <h3 className="consumo-subtitle">{t('yearly.title')}</h3>
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('yearly.columns.year')}</th>
                  <th>{t('yearly.columns.unit')}</th>
                  <th className="num">{t('yearly.columns.bills')}</th>
                  <th className="num">{t('yearly.columns.coveredDays')}</th>
                  <th className="num">{t('yearly.columns.consumption')}</th>
                  <th className="num">{t('yearly.columns.total')}</th>
                  <th className="num">{t('yearly.columns.readings')}</th>
                </tr>
              </thead>
              <tbody>
                {data.years.map((y) => (
                  <tr key={`${y.year}-${y.unit ?? ''}`}>
                    <td>{y.year}</td>
                    <td>{y.unit ?? '—'}</td>
                    <td className="num">{y.bills}</td>
                    <td className="num">
                      {y.coveredDays}
                      {y.coveredDays < daysInYear(y.year) && <span className="small muted"> {t('yearly.partial')}</span>}
                    </td>
                    <td className="num">{y.consumption ? formatQuantity(y.consumption, locale) : '—'}</td>
                    <td className="num">{formatMoney(y.amount, data.bills[0]?.currency ?? baseCurrency, locale)}</td>
                    <td className="num">
                      {y.actualBills} / {y.estimatedBills} / {y.unknownBills}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
