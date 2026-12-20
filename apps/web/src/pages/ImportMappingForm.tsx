import type { RefObject } from "react";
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
  onSubmit,
}: MappingFormProps) {
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2 ref={headingRef} tabIndex={-1}>
        2. Indicar o que é cada coluna
      </h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        <strong>{filename}</strong> · {headers.length} colunas detetadas
      </p>

      <div className="form-row">
        <div className="field">
          <label htmlFor="map-date">Data</label>
          <select
            id="map-date"
            value={mapping.date}
            onChange={(e) =>
              onMappingChange({ ...mapping, date: e.target.value })
            }
            required
          >
            <option value="">Escolher…</option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="map-dateformat">Formato da data</label>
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
            <option value="DMY">Dia/Mês/Ano — 15/08/2026</option>
            <option value="MDY">Mês/Dia/Ano — 08/15/2026</option>
            <option value="ISO">Ano-Mês-Dia — 2026-08-15</option>
          </select>
          <span id="map-dateformat-hint" className="small muted">
            Tem de ser indicado: 03/04 é 3 de abril ou 4 de março consoante
            o formato.
          </span>
        </div>

        <div className="field">
          <label htmlFor="map-desc">Descrição</label>
          <select
            id="map-desc"
            value={mapping.description}
            onChange={(e) =>
              onMappingChange({ ...mapping, description: e.target.value })
            }
            required
          >
            <option value="">Escolher…</option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="map-decimal">Separador decimal</label>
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
            <option value=",">Vírgula — 1.234,56</option>
            <option value=".">Ponto — 1,234.56</option>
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
        <legend className="small muted">Como vêm os valores</legend>
        <div className="row" style={{ marginBottom: "var(--space-3)" }}>
          <label className="row small" style={{ gap: "var(--space-1)" }}>
            <input
              type="radio"
              name="amountMode"
              checked={amountMode === "split"}
              onChange={() => onAmountModeChange("split")}
              style={{ width: "auto" }}
            />
            Colunas separadas de débito e crédito
          </label>
          <label className="row small" style={{ gap: "var(--space-1)" }}>
            <input
              type="radio"
              name="amountMode"
              checked={amountMode === "single"}
              onChange={() => onAmountModeChange("single")}
              style={{ width: "auto" }}
            />
            Uma coluna com sinal
          </label>
        </div>

        <div className="form-row">
          {amountMode === "single" ? (
            <div className="field">
              <label htmlFor="map-amount">Valor</label>
              <select
                id="map-amount"
                value={mapping.amount ?? ""}
                onChange={(e) =>
                  onMappingChange({ ...mapping, amount: e.target.value })
                }
                required
              >
                <option value="">Escolher…</option>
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
                <label htmlFor="map-debit">Débito (saídas)</label>
                <select
                  id="map-debit"
                  value={mapping.debit ?? ""}
                  onChange={(e) =>
                    onMappingChange({ ...mapping, debit: e.target.value })
                  }
                >
                  <option value="">Nenhuma</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="map-credit">Crédito (entradas)</label>
                <select
                  id="map-credit"
                  value={mapping.credit ?? ""}
                  onChange={(e) =>
                    onMappingChange({ ...mapping, credit: e.target.value })
                  }
                >
                  <option value="">Nenhuma</option>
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
              Identificador do banco (opcional)
            </label>
            <select
              id="map-extid"
              value={mapping.externalId ?? ""}
              onChange={(e) =>
                onMappingChange({ ...mapping, externalId: e.target.value })
              }
              aria-describedby="map-extid-hint"
            >
              <option value="">Nenhuma</option>
              {headers.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            <span id="map-extid-hint" className="small muted">
              Se existir, é o sinal mais forte contra duplicados.
            </span>
          </div>
        </div>
      </fieldset>

      {encoding === "windows-1252" && (
        <Alert tone="warning">
          Este ficheiro não é UTF-8: foi lido como Windows-1252. Confirme os acentos das descrições na pré-visualização antes de confirmar.
        </Alert>
      )}
      <button type="submit" disabled={pending}>
        {pending ? "A analisar…" : "Analisar ficheiro"}
      </button>
    </form>
  );
}
