import { useQuery } from '@tanstack/react-query';
import { api, type Account, type Category, type PreviewRecord, type Statement } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';

/** What the person said about one positive line of a card statement. Empty kind = ignore it. */
export interface CardChoice {
  kind: '' | 'REFUND' | 'PAYMENT';
  categoryId?: string;
  fromAccountId?: string;
  statementId?: string;
}

/** The selection sent to the server, `null` when ignored, `'incomplete'` while data is missing. */
export function cardSelection(record: PreviewRecord, choice: CardChoice | undefined) {
  if (!choice?.kind) return null;
  if (choice.kind === 'REFUND') {
    return choice.categoryId ? { recordId: record.id, cardLine: 'REFUND' as const, categoryId: choice.categoryId } : 'incomplete';
  }
  const existing = record.cardCredit?.existingPayment;
  if (existing) return { recordId: record.id, cardLine: 'PAYMENT' as const, linkToTransactionId: existing.transactionId };
  return choice.fromAccountId && choice.statementId
    ? { recordId: record.id, cardLine: 'PAYMENT' as const, paymentFromAccountId: choice.fromAccountId, statementId: choice.statementId }
    : 'incomplete';
}

/** Nothing is preselected: the server only suggests, and says why (decision C4-A). */
export function CardLineChoice({
  record,
  choice,
  onChange,
  cardId,
  currency,
  categories,
  accounts,
  locale,
}: {
  record: PreviewRecord;
  choice: CardChoice;
  onChange: (next: CardChoice) => void;
  cardId: string;
  currency: string;
  categories: Category[];
  accounts: Account[];
  locale: string;
}) {
  const line = record.lineNumber;
  const existing = record.cardCredit?.existingPayment;
  const statements = useQuery<Statement[]>({
    queryKey: ['statements', cardId],
    queryFn: () => api.get<Statement[]>(`/cards/${cardId}/statements`),
    enabled: choice.kind === 'PAYMENT' && !existing,
  });

  return (
    <div className="stack">
      <select
        aria-label={`O que é a linha ${line}`}
        value={choice.kind}
        disabled={record.errors.length > 0}
        onChange={(e) => onChange({ kind: e.target.value as CardChoice['kind'] })}
      >
        <option value="">Ignorar (não importar)</option>
        <option value="REFUND">Devolução</option>
        <option value="PAYMENT">Pagamento da fatura</option>
      </select>
      {record.cardCredit?.suggestion && (
        <span className="small muted">
          Sugestão: {record.cardCredit.suggestion.kind === 'PAYMENT' ? 'pagamento' : 'devolução'}.{' '}
          {record.cardCredit.suggestion.reason}
        </span>
      )}
      {choice.kind === 'REFUND' && (
        <select
          aria-label={`Categoria da linha ${line}`}
          value={choice.categoryId ?? ''}
          onChange={(e) => onChange({ ...choice, categoryId: e.target.value })}
        >
          <option value="">Categoria de receita…</option>
          {categories
            .filter((c) => c.type === 'INCOME')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
        </select>
      )}
      {choice.kind === 'PAYMENT' && existing && (
        <span className="small">
          Liga ao pagamento já registado; não cria outro.
          {existing.ambiguous && ' Há mais do que um com este valor: confirme depois qual ficou ligado.'}
        </span>
      )}
      {choice.kind === 'PAYMENT' && !existing && (
        <>
          <select
            aria-label={`Conta de origem da linha ${line}`}
            value={choice.fromAccountId ?? ''}
            onChange={(e) => onChange({ ...choice, fromAccountId: e.target.value })}
          >
            <option value="">Saiu da conta…</option>
            {accounts
              .filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT' && a.currency === currency)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          <select
            aria-label={`Fatura paga pela linha ${line}`}
            value={choice.statementId ?? ''}
            onChange={(e) => onChange({ ...choice, statementId: e.target.value })}
          >
            <option value="">Fatura paga…</option>
            {(statements.data ?? [])
              .filter((s) => Number(s.outstanding) > 0)
              .reverse()
              .map((s) => (
                <option key={s.id} value={s.id}>
                  Fecho {formatDate(s.closingDate, locale)} · em aberto {formatMoney(s.outstanding, s.currency, locale)}
                </option>
              ))}
          </select>
        </>
      )}
    </div>
  );
}
