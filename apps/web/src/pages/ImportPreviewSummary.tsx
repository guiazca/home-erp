import { useTranslation } from "react-i18next";
import type { ImportPreview } from "../lib/api";
import { FileLines, type FileAccounting } from "./import-outcome";
import { reasonText } from "../lib/problem-text";

/** The top of step 3: the bank, the warnings, the file lines and the counters. */
export function ImportPreviewSummary({ preview }: { preview: ImportPreview & FileAccounting }) {
  const { t } = useTranslation("imports");
  return (
    <>
      {preview.detectedBank && (
        <p className="small muted" style={{ marginTop: 0 }}>
          {t("summary.bank")}{" "}<strong>{preview.detectedBank.label}</strong>
          {t("summary.bankNote")}
        </p>
      )}
      {preview.warnings.length > 0 && (
        <div className="alert alert--warning" role="alert">
          {preview.warnings.map((w, i) => (
            <p key={i}>{reasonText(w)}</p>
          ))}
        </div>
      )}
      <FileLines
        physicalLines={preview.physicalLines}
        skippedLines={preview.skippedLines}
      />
      <div className="grid grid--stats">
        <div>
          <div className="stat__label">{t("summary.linesRead")}</div>
          <div className="stat__value">{preview.summary.total}</div>
        </div>
        <div>
          <div className="stat__label">{t("summary.new")}</div>
          <div className="stat__value positive">
            {preview.summary.importable}
          </div>
        </div>
        <div>
          <div className="stat__label">{t("summary.duplicates")}</div>
          <div className="stat__value">
            {preview.summary.exactDuplicates +
              preview.summary.probableDuplicates}
          </div>
        </div>
        <div>
          <div className="stat__label">{t("summary.withErrors")}</div>
          <div className="stat__value negative">
            {preview.summary.withErrors}
          </div>
        </div>
      </div>
    </>
  );
}
