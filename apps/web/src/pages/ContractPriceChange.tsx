import { todayIso } from '../lib/format';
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
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="ct-price-from">Novo preço válido a partir de</label>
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
          As faturas de períodos anteriores continuam a ser comparadas com o preço que tinham.
          {lastPrice ? ` Último preço desde ${lastPrice}: usar essa data corrige-o.` : ''}
        </span>
      </div>
      {priceFrom < todayIso() && (
        <label className="row small">
          <input type="checkbox" style={{ width: 'auto' }} checked={confirmPast} onChange={(e) => setConfirmPast(e.target.checked)} />
          Confirmo que este preço muda as comparações de períodos passados desde essa data
        </label>
      )}
    </div>
  );
}
