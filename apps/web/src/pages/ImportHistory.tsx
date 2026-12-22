import type { ImportBatchPage, Me } from "../lib/api";
import { formatDate } from "../lib/format";
import { useTranslation } from "react-i18next";
import { ImportBatchLines } from "./ImportBatchLines";

type HistoryProps = {
  batches: ImportBatchPage["items"] | undefined;
  loading: boolean;
  cursor: string | null;
  nextCursor: string | null;
  openBatch: string | null;
  onOpenBatch: (batchId: string | null) => void;
  onMove: (next: string | null) => void;
  locale: Me["household"]["locale"];
};

/** The past imports, one page at a time, and the lines of the one opened. */
export function ImportHistory({
  batches,
  loading,
  cursor,
  nextCursor,
  openBatch,
  onOpenBatch,
  onMove,
  locale,
}: HistoryProps) {
  const { t } = useTranslation("imports");
  return (
    <section className="card" style={{ marginTop: "var(--space-5)" }}>
      <h2>{t("history.title")}</h2>
      {loading && <p role="status" className="small muted">{t("history.loading")}</p>}
      {batches && batches.length > 0 && (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t("history.columns.date")}</th>
              <th>{t("history.columns.account")}</th>
              <th className="num">{t("history.columns.lines")}</th>
              <th className="num">{t("history.columns.duplicates")}</th>
              <th className="num">{t("history.columns.imported")}</th>
              <th>{t("history.columns.state")}</th>
              <th>{t("history.columns.target")}</th>
            </tr>
          </thead>
          <tbody>
            {batches.map((batch) => (
              <tr key={batch.id}>
                <td className="muted">
                  {formatDate(batch.createdAt.slice(0, 10), locale)}
                </td>
                <td>{batch.account ?? "—"}</td>
                <td className="num">{batch.totalRecords}</td>
                <td className="num">{batch.duplicateRecords}</td>
                <td className="num">{batch.importedRecords}</td>
                <td>
                  <span
                    className={`badge ${
                      batch.status === "CONFIRMED"
                        ? "badge--positive"
                        : "badge--neutral"
                    }`}
                  >
                    {batch.status === "CONFIRMED"
                      ? t("history.confirmed")
                      : t("history.pending")}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="secondary"
                    aria-label={t("history.viewLinesAria", {
                      date: formatDate(batch.createdAt.slice(0, 10), locale),
                      account: batch.account ?? t("history.noAccount"),
                    })}
                    onClick={() => onOpenBatch(batch.id)}
                  >
                    {t("history.viewLines")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      {(cursor || nextCursor) && (
        <div
          className="form-row"
          style={{ marginTop: "var(--space-3)", justifyContent: "flex-end", gap: "var(--space-2)" }}
        >
          {cursor && (
            <button type="button" className="secondary" onClick={() => onMove(null)}>
              {t("history.firstPage")}
            </button>
          )}
          {nextCursor && (
            <button
              type="button"
              onClick={() => onMove(nextCursor ?? null)}
            >
              {t("history.nextPage")}
            </button>
          )}
        </div>
      )}
      {openBatch && (
        <ImportBatchLines
          batchId={openBatch}
          locale={locale}
          onClose={() => onOpenBatch(null)}
        />
      )}
    </section>
  );
}
