import type { ImportBatchPage, Me } from "../lib/api";
import { formatDate } from "../lib/format";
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
  return (
    <section className="card" style={{ marginTop: "var(--space-5)" }}>
      <h2>Importações anteriores</h2>
      {loading && <p role="status" className="small muted">A carregar as importações anteriores…</p>}
      {batches && batches.length > 0 && (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Conta</th>
              <th className="num">Linhas</th>
              <th className="num">Duplicados</th>
              <th className="num">Importadas</th>
              <th>Estado</th>
              <th>Destino</th>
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
                      ? "Confirmada"
                      : "Por confirmar"}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`Ver linhas da importação de ${formatDate(batch.createdAt.slice(0, 10), locale)}, ${batch.account ?? "sem conta"}`}
                    onClick={() => onOpenBatch(batch.id)}
                  >
                    Ver linhas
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
              ← Primeira página
            </button>
          )}
          {nextCursor && (
            <button
              type="button"
              onClick={() => onMove(nextCursor ?? null)}
            >
              Próxima página →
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
