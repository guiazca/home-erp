import { useQuery } from '@tanstack/react-query';
import { api, type Account, type Category, type PreviewRecord, type Statement } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';

/** What the person said about one positive line of a card statement. Empty kind = ignore it. */
export interface CardChoice {
  kind: '' | 'REFUND' | 'PAYMENT';
  categoryId?: string;
  fromAccountId?: string;
  /** A statement id, or ADVANCE when nothing is being settled. */
  statementId?: string;
  allowExcess?: boolean;
  separateMovement?: boolean;
}

export const ADVANCE = 'advance';

/** The selection sent to the server, `null` when ignored, `'incomplete'` while data is missing. */
export function cardSelection(record: PreviewRecord, choice: CardChoice | undefined) {
  if (!choice?.kind) return null;
  if (choice.kind === 'REFUND') {
    return choice.categoryId ? { recordId: record.id, cardLine: 'REFUND' as const, categoryId: choice.categoryId } : 'incomplete';
  }
  const existing = record.cardCredit?.existingPayment;
  if (existing) return { recordId: record.id, cardLine: 'PAYMENT' as const, linkToTransactionId: existing.transactionId };
  const advance = choice.statementId === ADVANCE;
  if (!choice.fromAccountId || !choice.statementId || (advance && !choice.allowExcess)) return 'incomplete';
  return {
    recordId: record.id,
    cardLine: 'PAYMENT' as const,
    paymentFromAccountId: choice.fromAccountId,
    ...(advance ? {} : { statementId: choice.statementId }),
    ...(choice.allowExcess ? { allowExcess: true } : {}),
    ...(choice.separateMovement ? { separateMovement: true } : {}),
  };
}

/**
 * A bank line whose money already left as a card payment (C9). Left out unless
 * the person links it or states that it is another movement.
 */
export type BankPaymentChoice = '' | 'LINK' | 'SEPARATE';

export function RecordedCardPayment({
  line,
  linkable,
  value,
  onChange,
}: {
  line: number;
  linkable: boolean;
  value: BankPaymentChoice;
  onChange: (next: BankPaymentChoice) => void;
}) {
  return (
    <div className="stack">
      <span className="small">Esta saída já está registada como pagamento de um cartão.</span>
      <select
        aria-label={`Pagamento de cartão na linha ${line}`}
        value={value}
        onChange={(e) => onChange(e.target.value as BankPaymentChoice)}
      >
        <option value="">Ignorar (não importar)</option>
        {linkable && <option value="LINK">Ligar a esse pagamento</option>}
        <option value="SEPARATE">É outro movimento: importar como despesa</option>
      </select>
    </div>
  );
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
      {choice.kind === 'PAYMENT' && !existing && record.cardCredit?.linkedElsewhere && (
        <span className="small negative">
          Este pagamento já está registado e ligado ao extrato do banco: escolha «Ignorar», a não ser que seja outro
          pagamento.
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
            <option value={ADVANCE}>Antecipado (nenhuma fatura em dívida)</option>
          </select>
          <label className="row small">
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              aria-label={`Aceitar excedente na linha ${line}`}
              checked={choice.allowExcess ?? false}
              onChange={(e) => onChange({ ...choice, allowExcess: e.target.checked })}
            />
            O excedente fica como saldo a favor
          </label>
          <label className="row small">
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              aria-label={`Outro movimento na linha ${line}`}
              checked={choice.separateMovement ?? false}
              onChange={(e) => onChange({ ...choice, separateMovement: e.target.checked })}
            />
            Confirmo que não é um movimento já registado
          </label>
        </>
      )}
    </div>
  );
}
