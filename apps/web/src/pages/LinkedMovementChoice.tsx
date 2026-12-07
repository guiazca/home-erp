import type { PreviewRecord } from "../lib/api";
import { formatDate, formatMoney } from "../lib/format";
import type { BankPaymentChoice } from "./CardLineChoice";

/**
 * A line that may be a manual movement already recorded. The person links it to
 * that movement, or says it is another one; nothing is preselected.
 */
export function LinkedMovementChoice({
  line,
  candidate,
  value,
  locale,
  onChange,
}: {
  line: number;
  candidate: NonNullable<PreviewRecord["linkCandidate"]>;
  value: BankPaymentChoice;
  locale: string;
  onChange: (next: BankPaymentChoice) => void;
}) {
  const { movement } = candidate;
  return (
    <div className="stack">
      <span className="small">
        Possível duplicado de um movimento já registado: {formatDate(movement.date, locale)} ·{" "}
        {movement.description} · {formatMoney(movement.amount, movement.currency, locale)}
      </span>
      {candidate.ambiguous && (
        <span className="small negative">
          Há mais de um movimento igual à mesma distância: ligue só se for este.
        </span>
      )}
      <select
        aria-label={`Movimento registado na linha ${line}`}
        value={value}
        onChange={(e) => onChange(e.target.value as BankPaymentChoice)}
      >
        <option value="">Ignorar (não importar)</option>
        <option value="LINK">Ligar a este movimento</option>
        <option value="SEPARATE">É outro movimento: importar</option>
      </select>
    </div>
  );
}
