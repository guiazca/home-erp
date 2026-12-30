import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Category, type PreviewRecord, type Statement } from '../../../lib/api';
import { formatDate, formatMoney, signOf } from '../../../lib/format';
import { SeparateMovementDeclaration, separateMovementFlag, type LineRefusals } from './separate-movement';
import { NEW_CATEGORY } from './ImportCategoryForm';
import { StaleDataAlert } from '../../../ui';
import { reasonText } from '../../../lib/problem-text';
import { queryKeys } from '../../../lib/query-keys';

/** What the person said about one positive line of a card statement. Empty kind = ignore it. */
export interface CardChoice {
  kind: '' | 'REFUND' | 'PAYMENT';
  categoryId?: string;
  fromAccountId?: string;
  /** A statement id, or ADVANCE when nothing is being settled. */
  statementId?: string;
  allowExcess?: boolean;
  /** It repeats an imported line and is another movement. */
  separateMovement?: boolean;
  /** It is not the payment or expense already recorded. */
  notRecordedMovement?: boolean;
}

export const ADVANCE = 'advance';

/** The selection sent to the server, `null` when ignored, `'incomplete'` while data is missing. */
export function cardSelection(record: PreviewRecord, choice: CardChoice | undefined) {
  if (!choice?.kind) return null;
  if (choice.kind === 'REFUND') {
    if (!choice.categoryId || (record.verdict === 'EXACT' && !choice.separateMovement)) return 'incomplete';
    return {
      recordId: record.id,
      cardLine: 'REFUND' as const,
      categoryId: choice.categoryId,
      ...separateMovementFlag({
        repeatsImportedLine: choice.separateMovement,
        notThatRecordedMovement: choice.notRecordedMovement,
      }),
    };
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
    ...separateMovementFlag({
      repeatsImportedLine: choice.separateMovement,
      notThatRecordedMovement: choice.notRecordedMovement,
    }),
  };
}

/**
 * A bank line whose money already left as a card payment (C9). Left out unless
 * the person links it or states that it is another movement.
 */
export type BankPaymentChoice = '' | 'LINK' | 'SEPARATE';

export function RecordedCardPayment({
  line,
  value,
  onChange,
}: {
  line: number;
  value: BankPaymentChoice;
  onChange: (next: BankPaymentChoice) => void;
}) {
  const { t } = useTranslation('cards');
  return (
    <div className="stack">
      <span className="small">{t('lineChoice.duplicate')}</span>
      <select
        aria-label={t('lineChoice.recordedAria', { line })}
        value={value}
        onChange={(e) => onChange(e.target.value as BankPaymentChoice)}
      >
        <option value="">{t('lineChoice.ignore')}</option>
        <option value="LINK">{t('lineChoice.linkPayment')}</option>
        <option value="SEPARATE">{t('lineChoice.importAsExpense')}</option>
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
  refusals,
  onNewCategory,
}: {
  record: PreviewRecord;
  choice: CardChoice;
  onChange: (next: CardChoice) => void;
  cardId: string;
  currency: string;
  categories: Category[];
  accounts: Account[];
  locale: string;
  /** Why previous confirmations refused this line as a possible duplicate. */
  refusals?: LineRefusals;
  /** Opens the «Criar nova categoria» form of this line, when the page offers it. */
  onNewCategory?: () => void;
}) {
  const { t } = useTranslation('cards');
  const line = record.lineNumber;
  const existing = record.cardCredit?.existingPayment;
  const statements = useQuery<Statement[]>({
    queryKey: queryKeys.statements.ofCard(cardId),
    queryFn: () => api.get<Statement[]>(`/finance/cards/${cardId}/statements`),
    enabled: choice.kind === 'PAYMENT' && !existing,
  });

  return (
    <div className="stack">
      <select
        aria-label={t('lineChoice.kindAria', { line })}
        value={choice.kind}
        disabled={record.errors.length > 0}
        onChange={(e) => onChange({ kind: e.target.value as CardChoice['kind'] })}
      >
        <option value="">{t('lineChoice.ignore')}</option>
        <option value="REFUND">{t('lineChoice.refund')}</option>
        <option value="PAYMENT">{t('lineChoice.payment')}</option>
      </select>
      {record.cardCredit?.suggestion && (
        <span className="small muted">
          {t(record.cardCredit.suggestion.kind === 'PAYMENT' ? 'lineChoice.suggestionPayment' : 'lineChoice.suggestionRefund')}{' '}
          {reasonText(record.cardCredit.suggestion.reason)}
        </span>
      )}
      {choice.kind === 'REFUND' && (
        <select
          aria-label={t('lineChoice.categoryAria', { line })}
          value={choice.categoryId ?? ''}
          onChange={(e) =>
            e.target.value === NEW_CATEGORY && onNewCategory ? onNewCategory() : onChange({ ...choice, categoryId: e.target.value })
          }
        >
          <option value="">{t('lineChoice.incomeCategory')}</option>
          {categories
            .filter((c) => c.type === 'INCOME')
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          {onNewCategory && <option value={NEW_CATEGORY}>{t('lineChoice.newCategory')}</option>}
        </select>
      )}
      {(choice.kind === 'REFUND' || (choice.kind === 'PAYMENT' && !existing)) && (record.verdict === 'EXACT' || refusals?.imported) && (
        <SeparateMovementDeclaration
          kind="imported"
          line={line}
          checked={choice.separateMovement ?? false}
          onChange={(separateMovement) => onChange({ ...choice, separateMovement })}
        />
      )}
      {((choice.kind === 'REFUND' && refusals?.recorded) || (choice.kind === 'PAYMENT' && !existing)) && (
        <SeparateMovementDeclaration
          kind="recorded"
          line={line}
          checked={choice.notRecordedMovement ?? false}
          onChange={(notRecordedMovement) => onChange({ ...choice, notRecordedMovement })}
        />
      )}
      {choice.kind === 'PAYMENT' && existing && (
        <span className="small">
          {t('lineChoice.existingPayment')}
          {existing.ambiguous && t('lineChoice.ambiguous')}
        </span>
      )}
      {choice.kind === 'PAYMENT' && !existing && (
        <>
          <select
            aria-label={t('lineChoice.fromAccountAria', { line })}
            value={choice.fromAccountId ?? ''}
            onChange={(e) => onChange({ ...choice, fromAccountId: e.target.value })}
          >
            <option value="">{t('lineChoice.fromAccount')}</option>
            {accounts
              .filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT' && a.currency === currency)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
          {statements.data && statements.isError && <StaleDataAlert />}
          <select
            aria-label={t('lineChoice.statementAria', { line })}
            value={choice.statementId ?? ''}
            onChange={(e) => onChange({ ...choice, statementId: e.target.value })}
          >
            <option value="">{t('lineChoice.statement')}</option>
            {(statements.data ?? [])
              .filter((s) => signOf(s.outstanding) > 0)
              .reverse()
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {t('lineChoice.statementOption', {
                    closing: formatDate(s.closingDate, locale),
                    outstanding: formatMoney(s.outstanding, s.currency, locale),
                  })}
                </option>
              ))}
            <option value={ADVANCE}>{t('lineChoice.advance')}</option>
          </select>
          <label className="row small">
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              aria-label={t('lineChoice.allowExcessAria', { line })}
              checked={choice.allowExcess ?? false}
              onChange={(e) => onChange({ ...choice, allowExcess: e.target.checked })}
            />
            {t('lineChoice.allowExcess')}
          </label>
        </>
      )}
    </div>
  );
}
