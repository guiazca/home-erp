import { useTranslation } from 'react-i18next';
import { type BillVariance } from '../../../lib/api';
import { formatDate, formatMoney, formatPercent, formatQuantity, signOf } from '../../../lib/format';

export function VarianceView({ v, locale, baseCurrency }: { v: BillVariance; locale: string; baseCurrency: string }) {
  const { t } = useTranslation('utilities');
  const cur = v.current?.currency ?? baseCurrency;
  const unit = v.current?.consumptionUnit ?? '';
  const sign = (n: string) => (n.startsWith('-') ? 'negative' : n === '0' || /^0(\.0+)?$/.test(n) ? '' : 'positive');
  // A change from zero (or from a credit) has no percentage; the API answers 0 for it.
  const hasPercent = signOf(v.previous?.totalAmount) > 0;
  const rows: [string, string | null, boolean][] = [
    [t('compare.consumptionEffect'), v.consumptionEffect, true],
    [t('compare.priceEffect'), v.priceEffect, true],
    [t('compare.taxEffect'), v.taxEffect, true],
    [t('compare.unexplained'), v.unexplained, true],
  ];
  return (
    <div className="stack">
      <p style={{ margin: 0 }}>{v.narrative}</p>
      {v.previous && v.current && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th />
                <th>{t('compare.reference')}</th>
                <th>{t('compare.current')}</th>
                <th className="num">{t('compare.difference')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{t('compare.period')}</td>
                <td>
                  {formatDate(v.previous.periodStart, locale)} → {formatDate(v.previous.periodEnd, locale)}
                </td>
                <td>
                  {formatDate(v.current.periodStart, locale)} → {formatDate(v.current.periodEnd, locale)}
                </td>
                <td />
              </tr>
              <tr>
                <td>{t('compare.cost')}</td>
                <td>{formatMoney(v.previous.totalAmount, cur, locale)}</td>
                <td>{formatMoney(v.current.totalAmount, cur, locale)}</td>
                <td className={`num ${sign(v.totalDelta)}`}>
                  {formatMoney(v.totalDelta, cur, locale)}
                  {hasPercent ? ` (${formatPercent(v.totalDeltaPercent, locale)})` : ''}
                </td>
              </tr>
              <tr>
                <td>{t('compare.consumption')}</td>
                <td>{v.previous.consumption ? `${formatQuantity(v.previous.consumption, locale)} ${unit}` : '—'}</td>
                <td>{v.current.consumption ? `${formatQuantity(v.current.consumption, locale)} ${unit}` : '—'}</td>
                <td className={`num ${v.consumptionDelta ? sign(v.consumptionDelta) : ''}`}>
                  {v.consumptionDelta ? `${formatQuantity(v.consumptionDelta, locale)} ${unit}` : '—'}
                  {v.consumptionDeltaPercent ? ` (${formatPercent(v.consumptionDeltaPercent, locale)})` : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {v.previous && rows.every(([, val]) => val === null) && (
        <p className="small muted" style={{ margin: 0 }}>
          {t('compare.noDecomposition')}
        </p>
      )}
      {rows.some(([, val]) => val !== null) && (
        <div className="table-wrap">
          <table>
            <caption className="small muted" style={{ textAlign: 'left' }}>
              {t('compare.differenceCaption')}
            </caption>
            <tbody>
              {rows
                .filter(([, val]) => val !== null)
                .map(([label, val]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className={`num ${sign(val!)}`}>{formatMoney(val!, cur, locale)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {v.limitations.length > 0 && (
        <ul className="small muted" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
          {v.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
