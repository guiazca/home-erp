import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { ColumnMapping } from "../lib/api";
import { Alert } from "../ui";
import type { StatementEncoding } from "./decode-statement";

export type AmountMode = "single" | "split";

type MappingFormProps = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  filename: string;
  headers: string[];
  mapping: ColumnMapping;
  onMappingChange: (next: ColumnMapping) => void;
  amountMode: AmountMode;
  onAmountModeChange: (mode: AmountMode) => void;
  encoding: StatementEncoding | undefined;
  pending: boolean;
  /** Why the analysis cannot be sent yet (no account chosen), or null. */
  accountMissing: string | null;
  onSubmit: () => void;
};

/** Step 2 for other statements: say what each column is. */
export function ImportMappingForm({
  headingRef,
  filename,
  headers,
  mapping,
  onMappingChange,
  amountMode,
  onAmountModeChange,
  encoding,
  pending,
  accountMissing,
  onSubmit,
}: MappingFormProps) {
  const { t } = useTranslation("imports");
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2 ref={headingRef} tabIndex={-1}>
        {t("mapping.title")}
      </h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        <strong>{filename}</strong> · {t("mapping.detected", { n: headers.length })}
      </p>

      <div className="form-row">
        <div className="field">
          <label htmlFor="map-date">{t("mapping.date")}</label>
          <select
            id="map-date"
            value={mapping.date}
            onChange={(e) =>
              onMappingChange({ ...mapping, date: e.target.value })
            }
            required
          >
            <option value="">{t("choose")}</option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="map-dateformat">{t("mapping.dateFormat")}</label>
          <select
            id="map-dateformat"
            value={mapping.dateFormat}
            onChange={(e) =>
              onMappingChange({
                ...mapping,
                dateFormat: e.target.value as ColumnMapping["dateFormat"],
              })
            }
            aria-describedby="map-dateformat-hint"
          >
            <option value="DMY">{t("mapping.dmy")}</option>
            <option value="MDY">{t("mapping.mdy")}</option>
            <option value="ISO">{t("mapping.iso")}</option>
          </select>
          <span id="map-dateformat-hint" className="small muted">
            {t("mapping.dateFormatHint")}
          </span>
        </div>

        <div className="field">
          <label htmlFor="map-desc">{t("mapping.description")}</label>
          <select
            id="map-desc"
            value={mapping.description}
            onChange={(e) =>
              onMappingChange({ ...mapping, description: e.target.value })
            }
            required
          >
            <option value="">{t("choose")}</option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="map-decimal">{t("mapping.decimal")}</label>
          <select
            id="map-decimal"
            value={mapping.decimalSeparator}
            onChange={(e) =>
              onMappingChange({
                ...mapping,
                decimalSeparator: e.target
                  .value as ColumnMapping["decimalSeparator"],
              })
            }
          >
            <option value=",">{t("mapping.comma")}</option>
            <option value=".">{t("mapping.dot")}</option>
          </select>
        </div>
      </div>

      <fieldset
        style={{
          border: "1px solid var(--color-border)",
          borderRadius: "var(--radius-sm)",
          padding: "var(--space-3)",
          marginBottom: "var(--space-3)",
        }}
      >
        <legend className="small muted">{t("mapping.amountModes")}</legend>
        <div className="row" style={{ marginBottom: "var(--space-3)" }}>
          <label className="row small" style={{ gap: "var(--space-1)" }}>
            <input
              type="radio"
              name="amountMode"
              checked={amountMode === "split"}
              onChange={() => onAmountModeChange("split")}
              style={{ width: "auto" }}
            />
            {t("mapping.splitMode")}
          </label>
          <label className="row small" style={{ gap: "var(--space-1)" }}>
            <input
              type="radio"
              name="amountMode"
              checked={amountMode === "single"}
              onChange={() => onAmountModeChange("single")}
              style={{ width: "auto" }}
            />
            {t("mapping.singleMode")}
          </label>
        </div>

        <div className="form-row">
          {amountMode === "single" ? (
            <div className="field">
              <label htmlFor="map-amount">{t("mapping.amount")}</label>
              <select
                id="map-amount"
                value={mapping.amount ?? ""}
                onChange={(e) =>
                  onMappingChange({ ...mapping, amount: e.target.value })
                }
                required
              >
                <option value="">{t("choose")}</option>
                {headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="map-debit">{t("mapping.debit")}</label>
                <select
                  id="map-debit"
                  value={mapping.debit ?? ""}
                  onChange={(e) =>
                    onMappingChange({ ...mapping, debit: e.target.value })
                  }
                >
                  <option value="">{t("none")}</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="map-credit">{t("mapping.credit")}</label>
                <select
                  id="map-credit"
                  value={mapping.credit ?? ""}
                  onChange={(e) =>
                    onMappingChange({ ...mapping, credit: e.target.value })
                  }
                >
                  <option value="">{t("none")}</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
          <div className="field">
            <label htmlFor="map-extid">
              {t("mapping.externalId")}
            </label>
            <select
              id="map-extid"
              value={mapping.externalId ?? ""}
              onChange={(e) =>
                onMappingChange({ ...mapping, externalId: e.target.value })
              }
              aria-describedby="map-extid-hint"
            >
              <option value="">{t("none")}</option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <span id="map-extid-hint" className="small muted">
              {t("mapping.externalIdHint")}
            </span>
          </div>
        </div>
      </fieldset>

      {encoding === "windows-1252" && (
        <Alert tone="warning">
          {t("encodingWarning")}
        </Alert>
      )}
      {accountMissing && <Alert tone="warning">{accountMissing}</Alert>}
      <button type="submit" disabled={pending || accountMissing !== null}>
        {pending ? t("analysing") : t("analyse")}
      </button>
    </form>
  );
}
