import { useTranslation } from 'react-i18next';
import type { PriceAvailability, PriceObservation } from './api';

/** Histórico de preços, do mais antigo para o mais recente. Recebe a lista já ordenada pela API. */
export function ObservationsTable({ observations }: { observations: PriceObservation[] }) {
  const { t } = useTranslation('priceTracking');

  if (observations.length === 0) return <p>{t('historyEmpty')}</p>;

  return (
    <table aria-label={t('historyTitle')}>
      <thead>
        <tr>
          <th scope="col">{t('historyColumns.checkedAt')}</th>
          <th scope="col">{t('historyColumns.price')}</th>
          <th scope="col">{t('historyColumns.availability')}</th>
        </tr>
      </thead>
      <tbody>
        {observations.map((o) => (
          <tr key={o.id}>
            <td>{new Date(o.checkedAt).toLocaleString('pt-PT')}</td>
            <td>{`${o.price} ${o.currency}`}</td>
            <td>{availabilityLabel(o.availability, t)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function availabilityLabel(value: PriceAvailability, t: (key: string) => string): string {
  return t(`availability.${value}`);
}
