import { useTranslation } from 'react-i18next';
import { formatDate, todayIso } from '../../../lib/format';
import type { Dispatch, SetStateAction } from 'react';

type ContractPriceChangeProps = {
  priceFrom: string;
  setPriceFrom: Dispatch<SetStateAction<string>>;
  confirmPast: boolean;
  setConfirmPast: Dispatch<SetStateAction<boolean>>;
  lastPrice: string | undefined;
};

/** A new price, from a date; past periods keep their price unless confirmed. */
export function ContractPriceChange({ priceFrom, setPriceFrom, confirmPast, setConfirmPast, lastPrice }: ContractPriceChangeProps) {
  const { t } = useTranslation('contracts');
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="ct-price-from">{t('priceChange.from')}</label>
        <input
          id="ct-price-from"
          type="date"
          value={priceFrom}
          onChange={(e) => {
            setPriceFrom(e.target.value);
            // The confirmation was given for the previous date.
            setConfirmPast(false);
          }}
          required
        />
        <span className="small muted">
          {t('priceChange.hint')}
          {lastPrice ? t('priceChange.lastPrice', { date: formatDate(lastPrice) }) : ''}
        </span>
      </div>
      {priceFrom !== '' && priceFrom < todayIso() && (
        <label className="row small">
          <input type="checkbox" style={{ width: 'auto' }} checked={confirmPast} onChange={(e) => setConfirmPast(e.target.checked)} />
          {t('priceChange.confirmPast')}
        </label>
      )}
    </div>
  );
}
