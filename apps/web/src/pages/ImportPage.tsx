import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  ApiError,
  type Account,
  type CardSummary,
  type Category,
  type ColumnMapping,
  type ImportBatchPage,
  type ImportPreview,
  type Me,
  type PreviewRecord,
} from "../lib/api";
import { useCursorPaging } from "../lib/use-cursor-paging";
import { ImportCategoryForm, NEW_CATEGORY } from "./ImportCategoryForm";
import { formatDate, formatMoney, isNegative } from "../lib/format";
import { Alert, problemMessage, UnsavedChangesGuard } from "../ui";
import {
  CardLineChoice,
  RecordedCardPayment,
  cardSelection,
  type BankPaymentChoice,
  type CardChoice,
} from "./CardLineChoice";
import {
  SeparateMovementDeclaration,
  refusalKind,
  type LineRefusals,
  sameLineKey,
  separateMovementFlag,
} from "./separate-movement";
import { ImportBatchLines } from "./ImportBatchLines";
import { LinkedMovementChoice } from "./LinkedMovementChoice";
import {
  MAX_STATEMENT_BYTES,
  UNREADABLE_STATEMENT,
  readStatement,
  toBase64,
  type StatementEncoding,
} from "./decode-statement";
import { canWrite } from "../lib/permissions";
import {
  FileLines,
  LineList,
  NO_SUGGESTION,
  notImportedLines,
  whyNotSent,
  type ConfirmResponse,
  type FileAccounting,
  type NotImported,
} from "./import-outcome";

/**
 * Importação de extratos.
 *
 * O ecrã segue o pipeline do domínio e não o encurta:
 *   ficheiro → mapear colunas → PRÉ-VISUALIZAR → escolher → confirmar
 *
 * Nada é gravado antes da confirmação, e isso é dito ao utilizador em vez de
 * ser deixado implícito.
 */

type Step = "upload" | "detected" | "mapping" | "preview";

type Preview = ImportPreview & FileAccounting;

type ImportOutcome = {
  imported: number;
  refused: boolean;
  notImported: NotImported[];
};

type Selection = { recordId: string } & Record<string, unknown>;

/** Contas que recebem extratos: de dinheiro e de cartão de crédito. */
const isImportTarget = (a: Account): boolean =>
  (a.kind === "ASSET" && a.type !== "MEAL_BENEFIT") || a.type === "CREDIT_CARD";

/**
 * Pista de apresentação sobre o layout dos extratos brasileiros, só para saltar
 * o passo de mapeamento. Quem decide, e valida, é o servidor (`detectedBank`).
 */
function hintBrazilBank(text: string): string | null {
  for (const line of text.split(/\r?\n/).slice(0, 40)) {
    if (
      /^"?Data"?[,;]/i.test(line) &&
      /Detalhes/i.test(line) &&
      /Valor/i.test(line)
    ) {
      return "Banco do Brasil";
    }
    if (
      /^"?Data"?;/i.test(line) &&
      /Hist.{0,3}rico/i.test(line) &&
      /Cr.{0,3}dito/i.test(line)
    ) {
      return "Bradesco";
    }
  }
  return null;
}

/** Each file starts from this: nothing chosen for one file applies to the next. */
const DEFAULT_MAPPING: ColumnMapping = {
  date: "",
  description: "",
  dateFormat: "DMY",
  decimalSeparator: ",",
};

const VERDICT: Record<
  PreviewRecord["verdict"],
  { label: string; className: string }
> = {
  NEW: { label: "Novo", className: "badge--positive" },
  PROBABLE: { label: "Talvez duplicado", className: "badge--warning" },
  EXACT: { label: "Duplicado", className: "badge--negative" },
};

export function ImportPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  // Starting an import writes a batch on the server (ADR-0020): read-only members only see the history.
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<Step>("upload");
  const [accountId, setAccountId] = useState("");
  const [filename, setFilename] = useState("");
  const [content, setContent] = useState("");
  // The original bytes as they were read, sent instead of the text (IMP-021).
  const [original, setOriginal] = useState<{ base64: string; encoding: StatementEncoding } | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>(DEFAULT_MAPPING);
  const [amountMode, setAmountMode] = useState<"single" | "split">("split");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  // Category of an unticked line: kept so ticking it again restores it. Never sent.
  const [heldCategory, setHeldCategory] = useState<Record<string, string>>({});
  // Lines the person declared, in words on the screen, to be another movement.
  const [declared, setDeclared] = useState<Record<string, boolean>>({});
  // The same, about a payment or expense already recorded: a separate statement.
  const [declaredRecorded, setDeclaredRecorded] = useState<
    Record<string, boolean>
  >({});
  // Lines a confirmation refused as possible duplicates. Kept across restarts:
  // loading the file again is how the person answers the refusal.
  const [refusals, setRefusals] = useState<Record<string, LineRefusals>>({});
  const refusalOf = (record: PreviewRecord): LineRefusals | undefined =>
    refusals[sameLineKey(accountId, record)];
  const [cardChoices, setCardChoices] = useState<Record<string, CardChoice>>(
    {},
  );
  const [bankChoices, setBankChoices] = useState<
    Record<string, BankPaymentChoice>
  >({});
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  // The past import whose lines are being shown.
  const [openBatch, setOpenBatch] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [hintedBank, setHintedBank] = useState<string | null>(null);

  // A new step takes the focus to its heading, which also announces it.
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef<Step>("upload");
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    stepHeading.current?.focus();
  }, [step]);

  const accountsQuery = useQuery<Account[]>({
    queryKey: ["accounts"],
    queryFn: () => api.get<Account[]>("/accounts"),
    select: (list) => list.filter((a) => a.status === "ACTIVE"),
  });
  const { data: accounts } = accountsQuery;
  const categoriesQuery = useQuery<Category[]>({
    queryKey: ["categories"],
    queryFn: () => api.get<Category[]>("/categories/flat"),
  });
  const { data: categories } = categoriesQuery;
  const historyPaging = useCursorPaging("history");
  const historyCursor = historyPaging.cursor;
  // The page on screen stays while the next one loads, so the history does not vanish.
  const batchesQuery = useQuery<ImportBatchPage>({
    queryKey: ["imports", "history", historyCursor],
    queryFn: () =>
      api.get<ImportBatchPage>(
        `/imports${historyCursor ? `?cursor=${encodeURIComponent(historyCursor)}` : ""}`,
      ),
    placeholderData: keepPreviousData,
  });
  const batches = batchesQuery.data?.items;
  // A cursor that no longer names a batch answers an empty page: start again from the first page.
  const historyGone =
    historyCursor !== null && batchesQuery.isSuccess && !batchesQuery.isPlaceholderData && batches?.length === 0;
  const [historyRestarted, setHistoryRestarted] = useState(false);
  const resetHistory = historyPaging.reset;
  useEffect(() => {
    if (!historyGone) return;
    resetHistory();
    setHistoryRestarted(true);
  }, [historyGone, resetHistory]);
  const moveHistory = (next: string | null) => {
    setHistoryRestarted(false);
    historyPaging.goTo(next);
  };

  const leafCategories = useMemo(
    () => (categories ?? []).filter((c) => c.parentId),
    [categories],
  );
  // The line whose «Criar nova categoria» form is open, if any.
  const [creatingFor, setCreatingFor] = useState<string | null>(null);

  // Restarting or choosing a file starts a new attempt: late answers of an older one are ignored.
  const attempt = useRef(0);
  // The request is built from what is on screen at the moment of sending: the
  // mutation function is only refreshed in an effect and could still hold the
  // mapping of the previous file (XIMP-001).
  const analyseRequest = () => ({
    accountId,
    filename,
    ...(original
      ? { contentBase64: original.base64, encoding: original.encoding }
      : { content }),
    // An optional column left as "Nenhuma" is not sent: the server refuses "".
    mapping: Object.fromEntries(
      Object.entries({
        ...mapping,
        // Extratos reconhecidos: o servidor usa o mapeamento do próprio banco.
        ...(hintedBank
          ? { date: "Data", description: "Descrição", amount: "Montante" }
          : {}),
        ...(amountMode === "single"
          ? { debit: undefined, credit: undefined }
          : { amount: undefined }),
      }).filter(([, column]) => column !== ""),
    ),
  });
  const analyse = useMutation({
    mutationFn: (v: {
      startedIn: number;
      request: ReturnType<typeof analyseRequest>;
    }) => api.post<Preview>("/imports", v.request),
    onSuccess: (data, { startedIn }) => {
      if (startedIn !== attempt.current) return;
      setPreview(data);
      // Pré-seleciona o que é novo, sem erros e já com categoria sugerida.
      const initial: Record<string, string> = {};
      for (const record of data.records) {
        if (
          record.verdict === "NEW" &&
          !record.cardCredit &&
          !record.recordedCardPayment &&
          record.errors.length === 0 &&
          record.suggestedCategoryId &&
          !refusalOf(record)
        ) {
          initial[record.id] = record.suggestedCategoryId;
        }
      }
      setSelected(initial);
      setDeclared({});
      setDeclaredRecorded({});
      setStep("preview");
    },
  });

  // Cards, to import their statements: positive lines need the card's statements.
  const cardsQuery = useQuery<CardSummary[]>({
    queryKey: ["cards"],
    queryFn: () => api.get<CardSummary[]>("/cards"),
  });
  const { data: cards } = cardsQuery;
  // A reference read that failed leaves its options empty: say so, by name.
  const failedReads = [
    { label: "as contas", query: accountsQuery },
    { label: "as categorias", query: categoriesQuery },
    { label: "as importações anteriores", query: batchesQuery },
    { label: "os cartões", query: cardsQuery },
  ].filter((r) => r.query.isError);
  const card = cards?.find((c) => c.accountId === accountId);
  const cardLines = (preview?.records ?? []).map((record) =>
    record.cardCredit ? cardSelection(record, cardChoices[record.id]) : null,
  );
  const readyCardLines = cardLines.filter(
    (l) => l !== null && l !== "incomplete",
  );
  const incompleteCardLines = cardLines.includes("incomplete");
  /** A manual movement this line may be linked to; a card payment has its own choice. */
  const linkOffer = (r: PreviewRecord) =>
    r.linkCandidate && !r.recordedCardPayment && !r.cardCredit ? r.linkCandidate : null;
  const linkedBankLines = (preview?.records ?? []).flatMap((r) => {
    const target = r.recordedCardPayment?.linkTo ?? linkOffer(r)?.transactionId;
    return bankChoices[r.id] === "LINK" && target
      ? [{ recordId: r.id, linkToTransactionId: target }]
      : [];
  });
  /** The choice for a line that may already be recorded: drops what was selected unless it is another movement. */
  const chooseBank = (recordId: string, next: BankPaymentChoice): void => {
    setBankChoices((current) => ({ ...current, [recordId]: next }));
    if (next !== "SEPARATE") {
      setSelected((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([id]) => id !== recordId),
        ),
      );
    }
  };

  const selections = (): Selection[] => [
    ...Object.entries(selected).map(([recordId, categoryId]) => {
      return {
        recordId,
        categoryId,
        // Sent only after a declaration the person saw: a tick alone states nothing.
        ...separateMovementFlag({
          repeatsImportedLine: declared[recordId],
          notThatRecordedMovement:
            bankChoices[recordId] === "SEPARATE" || declaredRecorded[recordId],
        }),
      };
    }),
    ...(readyCardLines as Selection[]),
    ...linkedBankLines,
  ];

  const confirm = useMutation({
    mutationFn: (sent: Selection[]) =>
      api.post<ConfirmResponse>(`/imports/${preview!.batchId}/confirm`, {
        selections: sent,
      }),
    onSuccess: (result, sent) => {
      for (const key of ["cards", "statements", "calendar"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      const refusedNow = (result.errors ?? []).flatMap((e) => {
        const line = preview!.records.find((r) => r.id === e.recordId);
        const kind = refusalKind(e.message);
        return line && kind
          ? [{ key: sameLineKey(accountId, line), kind, message: e.message }]
          : [];
      });
      // Added to what the line already received: answering one refusal may reveal the other.
      setRefusals((current) => {
        const next = { ...current };
        for (const { key, kind, message } of refusedNow)
          next[key] = { ...next[key], [kind]: message };
        return next;
      });
      setOutcome({
        imported: result.imported,
        refused: Boolean(result.errors?.length),
        notImported: notImportedLines(
          preview!.records,
          new Set(sent.map((s) => s.recordId)),
          result,
          (r) =>
            whyNotSent(
              r,
              r.cardCredit && card
                ? "Não importada: não disse o que é esta linha (devolução ou pagamento)."
                : r.recordedCardPayment && bankChoices[r.id] !== "SEPARATE"
                  ? "Não importada: parece um pagamento de cartão já registado e ficou em «Ignorar»."
                  : linkOffer(r) && bankChoices[r.id] !== "SEPARATE"
                    ? "Não importada: parece um movimento já registado e ficou em «Ignorar»."
                    : r.suggestedCategoryId
                    ? undefined
                    : NO_SUGGESTION,
            ),
          preview!.skippedLines,
        ),
      });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["imports"] });
      reset();
    },
  });

  /** Forgets what belongs to the previous attempt, including its errors. */
  const newAttempt = (): void => {
    attempt.current += 1;
    analyse.reset();
    confirm.reset();
  };

  const reset = (): void => {
    newAttempt();
    setStep("upload");
    setFilename("");
    setContent("");
    setOriginal(null);
    setHeaders([]);
    setPreview(null);
    setSelected({});
    setHeldCategory({});
    setDeclared({});
    setDeclaredRecorded({});
    setCardChoices({});
    setBankChoices({});
    setReadError(null);
    setHintedBank(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const readFile = (file: File): void => {
    newAttempt();
    const startedIn = attempt.current;
    setReadError(null);
    setOutcome(null);

    // A refused file leaves nothing chosen, so it never blocks the next one.
    const refuse = (message: string): void => {
      setReadError(message);
      setContent("");
      setOriginal(null);
      setFilename("");
      if (fileInput.current) fileInput.current.value = "";
    };

    if (file.size > MAX_STATEMENT_BYTES) {
      refuse("Ficheiro demasiado grande. O limite é 750 KB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (startedIn !== attempt.current) return;
      // readAsArrayBuffer devolve ArrayBuffer; verificar em vez de forçar evita
      // "[object Object]" como conteúdo do extrato.
      if (!(reader.result instanceof ArrayBuffer)) {
        refuse("Não foi possível ler o ficheiro como texto.");
        return;
      }
      const statement = readStatement(reader.result);
      if (statement === null) {
        refuse(UNREADABLE_STATEMENT);
        return;
      }
      const text = statement.text;
      const kept = { base64: toBase64(reader.result), encoding: statement.encoding };
      const bank = hintBrazilBank(text);
      if (bank) {
        setContent(text);
        setOriginal(kept);
        setFilename(file.name);
        setHintedBank(bank);
        setMapping(DEFAULT_MAPPING);
        setAmountMode("split");
        setStep("detected");
        return;
      }
      const lines = text.split("\n");
      // Extratos com bloco de metadados (ex.: Millennium BCP): o cabeçalho é a
      // linha com «Data lançamento» e «Montante», não a primeira do ficheiro.
      const headerIdx = lines.findIndex(
        (l) => l.includes("Data lançamento") && l.includes("Montante"),
      );
      const firstLine = lines[headerIdx >= 0 ? headerIdx : 0] ?? "";
      // Deteta o separador da mesma forma que o servidor, para o mapeamento
      // mostrar as colunas certas antes de enviar o que quer que seja.
      const delimiter = [";", ",", "\t", "|"]
        .map((d) => ({ d, count: firstLine.split(d).length - 1 }))
        .sort((a, b) => b.count - a.count)[0];

      const cols = firstLine
        .replace(/^\uFEFF/, "")
        .split(delimiter && delimiter.count > 0 ? delimiter.d : ",")
        .map((h) => h.replace(/^"|"$/g, "").trim())
        .filter(Boolean);

      if (cols.length < 2) {
        refuse("Não foi possível reconhecer colunas neste ficheiro.");
        return;
      }

      setContent(text);
      setOriginal(kept);
      setFilename(file.name);
      setHeaders(cols);
      setMapping(
        headerIdx >= 0
          ? {
              ...DEFAULT_MAPPING,
              date: "Data lançamento",
              description: "Descrição",
              amount: "Montante",
              debit: undefined,
              credit: undefined,
              dateFormat: "DMY",
              decimalSeparator: ".",
            }
          : {
              ...DEFAULT_MAPPING,
              date: guess(cols, ["data", "date", "dt"]) ?? "",
              description:
                guess(cols, ["desc", "histor", "movimento", "memo"]) ?? "",
              debit: guess(cols, [
                "debit",
                "débito",
                "debito",
                "saida",
                "saída",
              ]),
              credit: guess(cols, ["credit", "crédito", "credito", "entrada"]),
              amount: guess(cols, ["valor", "amount", "montante", "importe"]),
            },
      );
      setAmountMode(headerIdx >= 0 ? "single" : "split");
      setStep("mapping");
    };
    reader.onerror = () => {
      if (startedIn === attempt.current)
        refuse("Não foi possível ler o ficheiro.");
    };
    reader.readAsArrayBuffer(file);
  };

  const selectedCount =
    Object.keys(selected).length +
    readyCardLines.length +
    linkedBankLines.length;
  // A ticked line without the declaration it needs: shown as already imported,
  // or refused by a previous confirmation (each refusal has its own).
  const undeclared = (preview?.records ?? []).filter((r) => {
    const refused = refusalOf(r);
    if (r.cardCredit && card) {
      const choice = cardChoices[r.id];
      // Linking books nothing, so it needs no declaration.
      if (
        !choice?.kind ||
        (choice.kind === "PAYMENT" && r.cardCredit.existingPayment)
      )
        return false;
      return (
        ((Boolean(refused?.imported) ||
          (choice.kind === "REFUND" && r.verdict === "EXACT")) &&
          !choice.separateMovement) ||
        (Boolean(refused?.recorded) && !choice.notRecordedMovement)
      );
    }
    if (!(r.id in selected)) return false;
    return (
      ((r.verdict === "EXACT" || Boolean(refused?.imported)) &&
        !declared[r.id]) ||
      (Boolean(refused?.recorded) &&
        bankChoices[r.id] !== "SEPARATE" &&
        !declaredRecorded[r.id])
    );
  });
  const uncategorised = (preview?.records ?? []).filter(
    (r) => selected[r.id] === "",
  );
  // Every failure is shown, including a lost connection (not an ApiError), never silently.
  // A lost confirmation may still have been recorded: say so before the person repeats it.
  // A proxy timeout (408/502/504) is the same case: the server may still be working on it (PRF-004).
  const confirmOutcomeUnknown =
    !(confirm.error instanceof ApiError) ||
    [408, 502, 504].includes(confirm.error.status);
  const error = analyse.error
    ? problemMessage(analyse.error)
    : confirm.error
      ? problemMessage(confirm.error) +
        (confirmOutcomeUnknown
          ? ' A importação pode já ter sido gravada: confirme no histórico antes de repetir.'
          : '')
      : null;

  // Work in progress: any step after the file is read, until the import is recorded.
  const importInProgress = step !== "upload" && outcome === null;

  return (
    <>
      <UnsavedChangesGuard dirty={importInProgress} />
      <div className="page-header">
        <div>
          <h1>Importar extrato</h1>
          <p className="muted small" style={{ margin: 0 }}>
            Nada é gravado antes de confirmar.
          </p>
        </div>
        {step !== "upload" && (
          <button
            className="secondary"
            onClick={reset}
            disabled={confirm.isPending}
          >
            Recomeçar
          </button>
        )}
      </div>
      {failedReads.map((r) => (
        <Alert key={r.label}>{`Não foi possível carregar ${r.label}. ${problemMessage(r.query.error) ?? ""}`.trim()}</Alert>
      ))}

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      {outcome && step === "upload" && (
        <Alert tone={outcome.notImported.length ? "warning" : "info"}>
          Importadas: {outcome.imported}. Não importadas:{" "}
          {outcome.notImported.length}.
          {outcome.notImported.length > 0 && (
            <LineList
              label="Linhas não importadas"
              lines={outcome.notImported}
            />
          )}
          {outcome.refused &&
            "Carregue o ficheiro outra vez para tentar de novo; as linhas já importadas aparecem como duplicadas."}
        </Alert>
      )}
      {readError && (
        <div className="alert alert--error" role="alert">
          {readError}
        </div>
      )}

      {/* --- Passo 1: ficheiro --- */}
      {step === "upload" && !writable && (
        <div className="card">
          <p className="muted">Só pode consultar as importações anteriores.</p>
        </div>
      )}
      {step === "upload" && writable && (
        <div className="card">
          <h2 ref={stepHeading} tabIndex={-1}>
            1. Escolher conta e ficheiro
          </h2>
          <div className="form-row">
            <div className="field">
              <label htmlFor="imp-account">Conta</label>
              <select
                id="imp-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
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
                  if (file) readFile(file);
                }}
                aria-describedby="imp-file-hint"
              />
              <span id="imp-file-hint" className="small muted">
                Até 750 KB. O ficheiro é lido no seu browser antes de ser enviado.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* --- Passo 2 (extratos reconhecidos): confirmar banco e conta --- */}
      {step === "detected" && hintedBank && writable && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            analyse.mutate({
              startedIn: attempt.current,
              request: analyseRequest(),
            });
          }}
        >
          <h2 ref={stepHeading} tabIndex={-1}>
            2. Extrato reconhecido: {hintedBank}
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
              onChange={(e) => setAccountId(e.target.value)}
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
          {original?.encoding === "windows-1252" && (
            <Alert tone="warning">
              Este ficheiro não é UTF-8: foi lido como Windows-1252. Confirme os acentos das descrições na pré-visualização antes de confirmar.
            </Alert>
          )}
          <button type="submit" disabled={analyse.isPending || !accountId}>
            {analyse.isPending ? "A analisar…" : "Analisar ficheiro"}
          </button>
        </form>
      )}

      {/* --- Passo 2: mapeamento --- */}
      {step === "mapping" && writable && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            analyse.mutate({
              startedIn: attempt.current,
              request: analyseRequest(),
            });
          }}
        >
          <h2 ref={stepHeading} tabIndex={-1}>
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
                  setMapping({ ...mapping, date: e.target.value })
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
                  setMapping({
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
                  setMapping({ ...mapping, description: e.target.value })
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
                  setMapping({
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
                  onChange={() => setAmountMode("split")}
                  style={{ width: "auto" }}
                />
                Colunas separadas de débito e crédito
              </label>
              <label className="row small" style={{ gap: "var(--space-1)" }}>
                <input
                  type="radio"
                  name="amountMode"
                  checked={amountMode === "single"}
                  onChange={() => setAmountMode("single")}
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
                      setMapping({ ...mapping, amount: e.target.value })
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
                        setMapping({ ...mapping, debit: e.target.value })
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
                        setMapping({ ...mapping, credit: e.target.value })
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
                    setMapping({ ...mapping, externalId: e.target.value })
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

          {original?.encoding === "windows-1252" && (
            <Alert tone="warning">
              Este ficheiro não é UTF-8: foi lido como Windows-1252. Confirme os acentos das descrições na pré-visualização antes de confirmar.
            </Alert>
          )}
          <button type="submit" disabled={analyse.isPending}>
            {analyse.isPending ? "A analisar…" : "Analisar ficheiro"}
          </button>
        </form>
      )}

      {/* --- Passo 3: pré-visualização --- */}
      {step === "preview" && preview && (
        <div className="stack">
          <section className="card">
            <h2 ref={stepHeading} tabIndex={-1}>
              3. Rever antes de gravar
            </h2>
            {preview.detectedBank && (
              <p className="small muted" style={{ marginTop: 0 }}>
                Banco reconhecido: <strong>{preview.detectedBank.label}</strong>
                . Linhas de saldo, totais e rodapés não são movimentos e ficam
                de fora.
              </p>
            )}
            {preview.warnings.length > 0 && (
              <div className="alert alert--warning" role="alert">
                {preview.warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            )}
            <FileLines
              physicalLines={preview.physicalLines}
              skippedLines={preview.skippedLines}
            />
            <div className="grid grid--stats">
              <div>
                <div className="stat__label">Linhas lidas</div>
                <div className="stat__value">{preview.summary.total}</div>
              </div>
              <div>
                <div className="stat__label">Novas</div>
                <div className="stat__value positive">
                  {preview.summary.importable}
                </div>
              </div>
              <div>
                <div className="stat__label">Duplicados</div>
                <div className="stat__value">
                  {preview.summary.exactDuplicates +
                    preview.summary.probableDuplicates}
                </div>
              </div>
              <div>
                <div className="stat__label">Com erro</div>
                <div className="stat__value negative">
                  {preview.summary.withErrors}
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Importar</th>
                    <th>Linha</th>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th className="num">Valor</th>
                    <th>Estado</th>
                    <th>Categoria</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.records.map((record) => {
                    const verdict = VERDICT[record.verdict];
                    const blocked = record.errors.length > 0;
                    const checked = record.id in selected;
                    const asksCard = Boolean(record.cardCredit && card);
                    // Until it is said to be another movement, such a line takes no category.
                    const offer = linkOffer(record);
                    const asksBank =
                      (Boolean(record.recordedCardPayment) || Boolean(offer)) &&
                      bankChoices[record.id] !== "SEPARATE";

                    return (
                      <tr key={record.id}>
                        <td>
                          {asksCard || asksBank ? (
                            <span className="small muted">
                              {cardChoices[record.id]?.kind ||
                              bankChoices[record.id] === "LINK"
                                ? "Sim"
                                : "Não"}
                            </span>
                          ) : (
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={blocked}
                              style={{ width: "auto" }}
                              aria-label={`Importar linha ${record.lineNumber}`}
                              onChange={(e) => {
                                if (!e.target.checked && checked) {
                                  setHeldCategory((current) => ({
                                    ...current,
                                    [record.id]: selected[record.id] ?? "",
                                  }));
                                }
                                setSelected((current) => {
                                  const next = { ...current };
                                  if (e.target.checked) {
                                    // Never a default category: only what the person chose
                                    // before, or what a rule suggested.
                                    next[record.id] =
                                      heldCategory[record.id] ??
                                      record.suggestedCategoryId ??
                                      "";
                                  } else {
                                    delete next[record.id];
                                  }
                                  return next;
                                });
                                if (!e.target.checked) {
                                  setCreatingFor((current) => (current === record.id ? null : current));
                                }
                                setDeclared((current) => ({
                                  ...current,
                                  [record.id]: false,
                                }));
                                setDeclaredRecorded((current) => ({
                                  ...current,
                                  [record.id]: false,
                                }));
                              }}
                            />
                          )}
                        </td>
                        <td className="muted small">{record.lineNumber}</td>
                        <td className="muted">
                          {record.date ? formatDate(record.date, locale) : "—"}
                        </td>
                        <td>
                          {record.description ?? "—"}
                          {record.duplicateReason && (
                            <div className="small muted">
                              {record.duplicateReason}
                            </div>
                          )}
                          {record.verdict === "PROBABLE" &&
                            !asksCard &&
                            !asksBank && (
                              <div className="small">
                                Atenção: «Talvez duplicado». Marcar esta linha
                                exige declarar que é outro movimento, se já
                                existe um movimento registado desta conta com o
                                mesmo valor em ±3 dias; sem essa declaração a
                                confirmação recusa-a.{" "}
                                {!offer && !record.recordedCardPayment && (
                                  <>Nenhum movimento registado é sugerido para esta linha.{" "}</>
                                )}
                                Se é o mesmo, deixe-a por marcar.
                              </div>
                            )}
                          {Object.values(refusalOf(record) ?? {}).map(
                            (message) => (
                              <div key={message} className="small">
                                A confirmação anterior recusou esta linha:{" "}
                                {message}
                              </div>
                            ),
                          )}
                          {(record.verdict === "EXACT" ||
                            refusalOf(record)?.imported) &&
                            checked &&
                            !asksCard &&
                            !asksBank && (
                              <SeparateMovementDeclaration
                                kind="imported"
                                line={record.lineNumber}
                                checked={declared[record.id] ?? false}
                                onChange={(next) =>
                                  setDeclared((current) => ({
                                    ...current,
                                    [record.id]: next,
                                  }))
                                }
                              />
                            )}
                          {/* A recorded card payment in the preview has its own choice, which says the same. */}
                          {refusalOf(record)?.recorded &&
                            !record.recordedCardPayment &&
                            !offer &&
                            checked &&
                            !asksCard && (
                              <SeparateMovementDeclaration
                                kind="recorded"
                                line={record.lineNumber}
                                checked={declaredRecorded[record.id] ?? false}
                                onChange={(next) =>
                                  setDeclaredRecorded((current) => ({
                                    ...current,
                                    [record.id]: next,
                                  }))
                                }
                              />
                            )}
                          {record.errors.map((err) => (
                            <div key={err} className="small negative">
                              {err}
                            </div>
                          ))}
                        </td>
                        <td
                          className={`num ${
                            record.amount && isNegative(record.amount)
                              ? "negative"
                              : "positive"
                          }`}
                        >
                          {record.amount
                            ? formatMoney(
                                record.amount,
                                record.currency ?? "EUR",
                                locale,
                              )
                            : "—"}
                        </td>
                        <td>
                          <span className={`badge ${verdict.className}`}>
                            {verdict.label}
                          </span>
                        </td>
                        <td>
                          {record.recordedCardPayment && (
                            <RecordedCardPayment
                              line={record.lineNumber}
                              value={bankChoices[record.id] ?? ""}
                              onChange={(next) => chooseBank(record.id, next)}
                            />
                          )}
                          {offer && (
                            <LinkedMovementChoice
                              line={record.lineNumber}
                              candidate={offer}
                              locale={locale}
                              value={bankChoices[record.id] ?? ""}
                              onChange={(next) => chooseBank(record.id, next)}
                            />
                          )}
                          {asksCard ? (
                            <>
                            <CardLineChoice
                              record={record}
                              choice={cardChoices[record.id] ?? { kind: "" }}
                              onChange={(next) => {
                                // Another kind of line, or none: an open creation form no longer applies.
                                setCreatingFor((current) => (current === record.id ? null : current));
                                setCardChoices((current) => ({
                                  ...current,
                                  [record.id]: next,
                                }));
                              }}
                              onNewCategory={() => setCreatingFor(record.id)}
                              cardId={card!.id}
                              refusals={refusalOf(record)}
                              currency={card!.currency}
                              categories={leafCategories}
                              accounts={accounts ?? []}
                              locale={locale}
                            />
                            {creatingFor === record.id && (
                              <ImportCategoryForm
                                type="INCOME"
                                mains={(categories ?? []).filter((c) => !c.parentId && c.type === "INCOME")}
                                onCreated={(created) => {
                                  // Only a refund line that is still a refund takes it.
                                  setCardChoices((current) => {
                                    const choice = current[record.id];
                                    if (choice?.kind !== "REFUND") return current;
                                    return { ...current, [record.id]: { ...choice, categoryId: created.id } };
                                  });
                                  setCreatingFor(null);
                                }}
                                onCancel={() => setCreatingFor(null)}
                              />
                            )}
                            </>
                          ) : asksBank ? null : (
                            <>
                            <select
                              value={
                                selected[record.id] ??
                                heldCategory[record.id] ??
                                ""
                              }
                              disabled={!checked}
                              aria-label={`Categoria da linha ${record.lineNumber}`}
                              onChange={(e) => {
                                if (e.target.value === NEW_CATEGORY) {
                                  setCreatingFor(record.id);
                                  return;
                                }
                                setSelected((current) => ({
                                  ...current,
                                  [record.id]: e.target.value,
                                }));
                              }}
                            >
                              <option value="">Escolher…</option>
                              {leafCategories
                                .filter(
                                  (c) =>
                                    c.type ===
                                    (record.amount && isNegative(record.amount)
                                      ? "EXPENSE"
                                      : "INCOME"),
                                )
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.path}
                                  </option>
                                ))}
                              <option value={NEW_CATEGORY}>Criar nova categoria…</option>
                            </select>
                            {creatingFor === record.id && (
                              <ImportCategoryForm
                                type={
                                  record.amount && isNegative(record.amount)
                                    ? "EXPENSE"
                                    : "INCOME"
                                }
                                mains={(categories ?? []).filter(
                                  (c) =>
                                    !c.parentId &&
                                    c.type ===
                                      (record.amount && isNegative(record.amount)
                                        ? "EXPENSE"
                                        : "INCOME"),
                                )}
                                onCreated={(created) => {
                                  // Selected in this line only; the other choices stay as they are.
                                  setSelected((current) => ({
                                    ...current,
                                    [record.id]: created.id,
                                  }));
                                  setCreatingFor(null);
                                }}
                                onCancel={() => setCreatingFor(null)}
                              />
                            )}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <div className="card spread">
            <span className="small muted" role="status">
              {selectedCount} de {preview.summary.total} linhas selecionadas.
              {undeclared.length > 0 &&
                ` Falta a declaração de outro movimento na linha ${undeclared.map((r) => r.lineNumber).join(", ")}.`}
              {uncategorised.length > 0 &&
                ` Falta a categoria na linha ${uncategorised.map((r) => r.lineNumber).join(", ")}.`}
              {incompleteCardLines && " Há linhas do cartão por completar."}
            </span>
            <button
              onClick={() => confirm.mutate(selections())}
              disabled={
                confirm.isPending ||
                selectedCount === 0 ||
                incompleteCardLines ||
                undeclared.length > 0 ||
                Object.values(selected).some((v) => !v)
              }
            >
              {confirm.isPending
                ? "A importar…"
                : `Importar ${selectedCount} lançamentos`}
            </button>
          </div>
        </div>
      )}

      {/* --- Histórico --- */}
      {step === "upload" && historyRestarted && (
        <Alert tone="info">A página pedida já não existe; a mostrar a primeira página.</Alert>
      )}
      {step === "upload" && ((historyCursor !== null && !historyGone) || (batches && batches.length > 0)) && (
        <section className="card" style={{ marginTop: "var(--space-5)" }}>
          <h2>Importações anteriores</h2>
          {batchesQuery.isFetching && <p role="status" className="small muted">A carregar as importações anteriores…</p>}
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
                        onClick={() => setOpenBatch(batch.id)}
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
          {(historyCursor || batchesQuery.data?.nextCursor) && (
            <div
              className="form-row"
              style={{ marginTop: "var(--space-3)", justifyContent: "flex-end", gap: "var(--space-2)" }}
            >
              {historyCursor && (
                <button type="button" className="secondary" onClick={() => moveHistory(null)}>
                  ← Primeira página
                </button>
              )}
              {batchesQuery.data?.nextCursor && (
                <button
                  type="button"
                  onClick={() => moveHistory(batchesQuery.data?.nextCursor ?? null)}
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
              onClose={() => setOpenBatch(null)}
            />
          )}
        </section>
      )}
    </>
  );
}

/** Adivinha a coluna pelo nome. É só uma sugestão — o utilizador confirma. */
function guess(headers: string[], needles: string[]): string | undefined {
  return headers.find((header) => {
    const normalized = header.toLowerCase();
    return needles.some((needle) => normalized.includes(needle));
  });
}
