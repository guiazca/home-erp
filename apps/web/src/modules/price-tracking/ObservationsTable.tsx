import { useTranslation } from 'react-i18next';
import { formatDateTime, formatMoney } from '../../lib/format';
import type { PriceObservation } from './api';

/** Histórico de preços, do mais antigo para o mais recente. Recebe a lista já ordenada pela API. */
export function ObservationsTable({ observations }: { observations: PriceObservation[] }) {
  const { t } = useTranslation('priceTracking');

  if (observations.length === 0) return <p className="empty small">{t('historyEmpty')}</p>;

  return (
    <div className="table-wrap">
      <table aria-label={t('historyTitle')}>
        <thead>
          <tr>
            <th scope="col">{t('historyColumns.checkedAt')}</th>
            <th scope="col">{t('historyColumns.price')}</th>
            <th scope="col">{t('historyColumns.availability')}</th>
            <th scope="col">{t('historyColumns.origin')}</th>
          </tr>
        </thead>
        <tbody>
          {observations.map((o) => (
            <tr key={o.id}>
              <td>{formatDateTime(o.checkedAt)}</td>
              <td>{formatMoney(o.price, o.currency)}</td>
              <td>{t(`availability.${o.availability}`)}</td>
              <td>{t(`origin.${o.origin}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
