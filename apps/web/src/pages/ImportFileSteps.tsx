import type { RefObject } from "react";
import type { Account } from "../lib/api";
import { Alert } from "../ui";
import type { StatementEncoding } from "./decode-statement";
import { isImportTarget } from "./import-detection";

/** Step 1: the destination account and the statement file. */
type UploadStepProps = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  accountId: string;
  onAccountChange: (accountId: string) => void;
  accounts: Account[] | undefined;
  fileInput: RefObject<HTMLInputElement | null>;
  onFile: (file: File) => void;
};

export function ImportUploadStep({
  headingRef,
  accountId,
  onAccountChange,
  accounts,
  fileInput,
  onFile,
}: UploadStepProps) {
  return (
    <div className="card">
      <h2 ref={headingRef} tabIndex={-1}>
        1. Escolher conta e ficheiro
      </h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="imp-account">Conta</label>
          <select
            id="imp-account"
            value={accountId}
            onChange={(e) => onAccountChange(e.target.value)}
            required
          >
            <option value="">Escolher…</option>
            {accounts?.filter(isImportTarget).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="imp-file">Ficheiro CSV</label>
          <input
            id="imp-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            ref={fileInput}
            disabled={!accountId}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
            }}
            aria-describedby="imp-file-hint"
          />
          <span id="imp-file-hint" className="small muted">
            Até 750 KB. O ficheiro é lido no seu browser antes de ser enviado.
          </span>
        </div>
      </div>
    </div>
  );
}

/** Step 2 for a recognised bank layout: confirm the destination account. */
type DetectedStepProps = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  bank: string;
  filename: string;
  accountId: string;
  onAccountChange: (accountId: string) => void;
  accounts: Account[] | undefined;
  encoding: StatementEncoding | undefined;
  pending: boolean;
  onSubmit: () => void;
};

export function ImportDetectedStep({
  headingRef,
  bank,
  filename,
  accountId,
  onAccountChange,
  accounts,
  encoding,
  pending,
  onSubmit,
}: DetectedStepProps) {
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2 ref={headingRef} tabIndex={-1}>
        2. Extrato reconhecido: {bank}
      </h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        <strong>{filename}</strong> · as colunas, datas e valores em reais
        são lidos automaticamente; não precisa de mapear nada.
      </p>
      <div className="field">
        <label htmlFor="det-account">Conta de destino</label>
        <select
          id="det-account"
          value={accountId}
          onChange={(e) => onAccountChange(e.target.value)}
          required
        >
          {accounts?.filter(isImportTarget).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
      </div>
      {accounts?.find((a) => a.id === accountId)?.currency !== "BRL" && (
        <div className="alert alert--warning" role="alert">
          Este extrato está em BRL e a conta escolhida não. Escolha uma
          conta em BRL; BRL e EUR nunca são somados diretamente.
        </div>
      )}
      {encoding === "windows-1252" && (
        <Alert tone="warning">
          Este ficheiro não é UTF-8: foi lido como Windows-1252. Confirme os acentos das descrições na pré-visualização antes de confirmar.
        </Alert>
      )}
      <button type="submit" disabled={pending || !accountId}>
        {pending ? "A analisar…" : "Analisar ficheiro"}
      </button>
    </form>
  );
}
