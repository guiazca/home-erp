import { useTranslation } from "react-i18next";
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
  const { t } = useTranslation("imports");
  const { movement } = candidate;
  return (
    <div className="stack">
      <span className="small">
        {t("linked.possible")} {formatDate(movement.date, locale)} ·{" "}
        {movement.description} · {formatMoney(movement.amount, movement.currency, locale)}
      </span>
      {candidate.ambiguous && (
        <span className="small negative">
          {t("linked.ambiguous")}
        </span>
      )}
      <select
        aria-label={t("linked.ariaLine", { line })}
        value={value}
        onChange={(e) => onChange(e.target.value as BankPaymentChoice)}
      >
        <option value="">{t("linked.ignore")}</option>
        <option value="LINK">{t("linked.link")}</option>
        <option value="SEPARATE">{t("linked.separate")}</option>
      </select>
    </div>
  );
}
