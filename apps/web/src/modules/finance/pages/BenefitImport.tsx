import { signOf } from '../../../lib/format';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Category, type Me } from '../../../lib/api';
import type { BenefitCard, BenefitMovement } from '../../../lib/benefits';
import { useSavedBaseline } from '../../../ui';
import { refusalKind, sameLineKey, separateMovementFlag, type LineRefusals } from './separate-movement';
import { unreadableStatement, decodeStatement } from './decode-statement';
import { noSuggestion, notImportedLines, unansweredCount, whyNotSent } from './import-outcome';
import { finishConfirmation, isOutcomeUnknown, type ConfirmationStatus, type ConfirmStart } from './import-confirmation';
import { BenefitImportConfirmation } from './BenefitImportConfirmation';
import { BenefitImportDone } from './BenefitImportDone';
import { BenefitImportFileStep } from './BenefitImportFileStep';
import {
  type PreviewRecord,
  type Preview,
  type Selection,
  type Choice,
  NO_DECLARATION,
  DEFAULT_MAPPING,
  guess,
  headerColumns,
} from './benefit-import-model';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Importação manual de um extrato CSV para um cartão. O servidor guarda o texto
 * descodificado (em UTF-8) e as linhas; nada é registado sem confirmação.
 */
export { headerColumns } from './benefit-import-model';

export function BenefitImport({
  me,
  card,
  movements,
  onClose,
}: {
  me: Me;
  card: BenefitCard;
  movements: BenefitMovement[];
  onClose: () => void;
}) {
  const { t } = useTranslation('benefits');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{ name: string; content: string; columns: string[] } | null>(null);
  const [mapping, setMapping] = useState(DEFAULT_MAPPING);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  // Lines a confirmation refused as possible duplicates. Kept when the file is
  // loaded again, which is how the person answers the refusal.
  const [refusals, setRefusals] = useState<Record<string, LineRefusals>>({});
  const refusalOf = (r: PreviewRecord): LineRefusals | undefined => refusals[sameLineKey(card.id, r)];
  const [readError, setReadError] = useState<string | null>(null);
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  const expenseCategories = (categories.data ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);
  const reversible = movements.filter((m) => m.status !== 'CANCELLED' && signOf(m.reversibleAmount) !== 0);

  // Each chosen file is a new attempt: late answers of a replaced one are ignored.
  const attempt = useRef(0);
  const read = async (input: HTMLInputElement, selected: File) => {
    const startedIn = ++attempt.current;
    analyse.reset();
    setReadError(null);
    setPreview(null);
    const refuse = (message: string) => {
      setReadError(message);
      setFile(null);
      input.value = '';
    };
    let bytes: ArrayBuffer;
    try {
      bytes = await selected.arrayBuffer();
    } catch {
      if (startedIn === attempt.current) refuse(t('import.readFailed'));
      return;
    }
    if (startedIn !== attempt.current) return;
    const content = decodeStatement(bytes);
    if (content === null) {
      refuse(unreadableStatement());
      return;
    }
    const columns = headerColumns(content);
    setFile({ name: selected.name, content, columns });
    setMapping({
      ...DEFAULT_MAPPING,
      date: guess(columns, /^data|date/i),
      description: guess(columns, /descri|lan[cç]amento|memo/i),
      amount: guess(columns, /montante|valor|amount/i),
    });
  };

  const analyse = useMutation({
    mutationFn: (_startedIn: number) =>
      api.post<Preview>('/finance/imports', {
        accountId: card.id,
        filename: file!.name,
        content: file!.content,
        mapping,
      }),
    onSuccess: (result, startedIn) => {
      if (startedIn !== attempt.current) return;
      setPreview(result);
      setChoices(
        Object.fromEntries(
          result.records.map((r) => [
            r.id,
            {
              // Only lines that look new start selected; positive lines wait for a decision.
              include:
                !refusalOf(r) &&
                r.verdict === 'NEW' &&
                r.errors.length === 0 &&
                Boolean(r.amount?.startsWith('-')) &&
                Boolean(r.suggestedCategoryId),
              categoryId: r.suggestedCategoryId ?? '',
              benefitKind: '',
              reversalOfTransactionId: '',
              ...NO_DECLARATION,
            } satisfies Choice,
          ]),
        ),
      );
    },
  });

  const selections = (): Selection[] =>
    preview!.records
      .filter((r) => choices[r.id]?.include)
      .map((r) => {
        const c = choices[r.id]!;
        const base = {
          recordId: r.id,
          ...separateMovementFlag({ repeatsImportedLine: c.separateMovement, notThatRecordedMovement: c.notRecordedMovement }),
        };
        return r.amount?.startsWith('-')
          ? { ...base, categoryId: c.categoryId || undefined }
          : { ...base, benefitKind: c.benefitKind || undefined, reversalOfTransactionId: c.reversalOfTransactionId || undefined };
      });

  // The same as the statement import: a long confirmation answers at once and is followed (#157).
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const confirm = useMutation({
    mutationFn: async (sent: Selection[]) => {
      const batchId = preview!.batchId;
      const start = await api.post<ConfirmStart>(`/finance/imports/${batchId}/confirm`, { selections: sent });
      return finishConfirmation(start, batchId, (path) => api.get<ConfirmationStatus>(path), {
        onProgress: (status) => setProgress({ done: status.done, total: status.total }),
      });
    },
    onSettled: () => setProgress(null),
    onSuccess: (result) => {
      // Added to what the line already received: answering one refusal may reveal the other.
      setRefusals((current) => {
        const next = { ...current };
        for (const e of result.errors ?? []) {
          const line = preview!.records.find((r) => r.id === e.recordId);
          const kind = refusalKind(e.reason.code);
          if (line && kind) {
            const key = sameLineKey(card.id, line);
            next[key] = { ...next[key], [kind]: e.message };
          }
        }
        return next;
      });
      for (const queryKey of [
        queryKeys.benefitCards.all,
        queryKeys.benefitMovements.all,
        queryKeys.benefitReversible.all,
        queryKeys.benefitReport.all,
        queryKeys.dashboard.all,
        queryKeys.transactions.all,
        queryKeys.accounts.all,
        queryKeys.calendar.all,
        queryKeys.budget.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });

  const update = (id: string, patch: Partial<Choice>) => setChoices((all) => ({ ...all, [id]: { ...all[id]!, ...patch } }));
  // A line that looks like something already recorded is never ticked for the person.
  const decide = (r: PreviewRecord, patch: Partial<Choice>, chosen: boolean) =>
    update(r.id, r.verdict === 'NEW' && !refusalOf(r) ? { ...patch, include: chosen } : patch);
  const ready = (r: PreviewRecord) => {
    const c = choices[r.id];
    if (!c) return false;
    if (r.amount?.startsWith('-')) return Boolean(c.categoryId);
    return c.benefitKind === 'TOP_UP' || (c.benefitKind === 'REVERSAL' && Boolean(c.reversalOfTransactionId));
  };
  const selected = (preview?.records ?? []).filter((r) => choices[r.id]?.include);
  // A ticked line a previous confirmation refused waits for the declaration that answers it.
  const undeclared = selected.filter(
    (r) => (refusalOf(r)?.imported && !choices[r.id]!.separateMovement) || (refusalOf(r)?.recorded && !choices[r.id]!.notRecordedMovement),
  );

  const { dirty, markSaved } = useSavedBaseline([file, mapping, preview, choices, refusals, readError]);
  if (confirm.data) {
    const sent = new Set(confirm.variables.map((x) => x.recordId));
    const notImported = notImportedLines(
      preview!.records,
      sent,
      confirm.data,
      (r) => whyNotSent(r, !r.amount?.startsWith('-') ? t('import.notSentNoKind') : r.suggestedCategoryId ? undefined : noSuggestion()),
      preview!.skippedLines,
    );
    return (
      <BenefitImportDone
        imported={confirm.data.imported}
        notImported={notImported}
        unanswered={unansweredCount(sent.size, confirm.data)}
        canRetry={(confirm.data.errors ?? []).some((e) => refusalKind(e.reason.code))}
        onRetry={() => {
          analyse.reset();
          confirm.reset();
          setPreview(null);
          setFile(null);
          // The confirmed lines are saved: only the file chosen next is pending (#619).
          markSaved([null, mapping, null, choices, refusals, readError]);
        }}
        onClose={onClose}
      />
    );
  }

  if (!preview) {
    return (
      <BenefitImportFileStep
        card={card}
        dirty={dirty}
        file={file}
        mapping={mapping}
        setMapping={setMapping}
        readError={readError}
        onRead={read}
        pending={analyse.isPending}
        error={analyse.error}
        onSubmit={() => file && analyse.mutate(attempt.current)}
        onCancel={onClose}
      />
    );
  }

  return (
    <BenefitImportConfirmation
      preview={preview}
      card={card}
      locale={locale}
      categoriesStale={Boolean(categories.data && categories.isError)}
      choices={choices}
      refusalOf={refusalOf}
      update={update}
      decide={decide}
      expenseCategories={expenseCategories}
      reversible={reversible}
      selected={selected}
      undeclared={undeclared}
      ready={ready}
      confirmError={confirm.error}
      // While the outcome is unknown the batch may already be recorded: no second send (FIN-057).
      confirmUncertain={confirm.isError && isOutcomeUnknown(confirm.error)}
      confirmPending={confirm.isPending}
      confirmProgress={progress}
      onConfirm={() => confirm.mutate(selections())}
      onClose={onClose}
    />
  );
}
