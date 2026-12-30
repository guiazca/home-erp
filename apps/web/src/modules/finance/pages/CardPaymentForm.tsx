import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Account, type CardSummary, type Statement } from '../../../lib/api';
import { ConfirmDialog, FormCard, MoneyField, SelectField, StaleDataAlert, TextField, useIsDirty } from '../../../ui';
import { formatDate, formatMoney, signOf, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';
import { generateIdempotencyKey } from '../../../lib/idempotency';
import { queryKeys } from '../../../lib/query-keys';

/** A bank expense that may already hold this debit: the person decides, the server never guesses. */
type BankChoice = { kind: 'link'; id: string } | { kind: 'separate' } | null;

type BankCandidate = { id: string; date: string; description: string };

/** The amount as the server reads it, or null while the field is not yet a valid amount. */
function readApiAmount(text: string, currency: string, prefilled?: string): string | null {
  try {
    return toApiDecimal(text, amountRule(currency), prefilled);
  } catch {
    return null;
  }
}

/** "13.000000" → "13.00", without turning the amount into a number. */

/**
 * The one way to pay a card, also where a transfer to it was meant (C9):
 * in full, in part, in advance or above what is owed. The server decides what
 * is allowed; going above needs the box to be ticked.
 */
export function CardPaymentForm({
  card,
  accounts,
  locale,
  initialStatementId,
  initialFromAccountId,
  onDone,
  onCancel,
}: {
  card: CardSummary;
  accounts: Account[];
  locale: string;
  initialStatementId?: string;
  initialFromAccountId?: string;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation('cards');
  const queryClient = useQueryClient();
  // One key per opened form: sending it twice pays once.
  const [idempotencyKey] = useState(generateIdempotencyKey);
  const [fromAccountId, setFrom] = useState(initialFromAccountId ?? '');
  // null = not chosen by the person: the oldest statement owing, and its whole amount.
  const [statementChoice, setStatement] = useState<string | null>(initialStatementId ?? null);
  const [typed, setTyped] = useState<string | null>(null);
  const [allowExcess, setAllowExcess] = useState(false);
  const [date, setDate] = useState(todayIso());
  const [bankChoice, setBankChoice] = useState<BankChoice>(null);

  const statements = useQuery<Statement[]>({
    queryKey: queryKeys.statements.ofCard(card.id),
    queryFn: () => api.get<Statement[]>(`/finance/cards/${card.id}/statements`),
  });
  // Oldest first. The list is only offered; the amounts come from the server.
  const owing = (statements.data ?? []).filter((s) => signOf(s.outstanding) > 0).reverse();
  const statementId = statementChoice ?? owing[0]?.id ?? '';
  const selected = owing.find((s) => s.id === statementId);
  const prefilled = selected ? amountFieldText(selected.outstanding, card.currency) : undefined;
  const amount = typed ?? prefilled ?? '';
  const sources = accounts.filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT' && a.currency === card.currency);
  const apiAmount = readApiAmount(amount, card.currency, prefilled);

  // Bank expenses of the source account that may already hold this debit (imported first).
  const candidates = useQuery<BankCandidate[]>({
    queryKey: queryKeys.cardPaymentCandidates.list(fromAccountId, apiAmount, date),
    enabled: Boolean(fromAccountId && apiAmount && date),
    queryFn: () =>
      api.get<BankCandidate[]>(
        `/finance/transactions/card-payment-candidates?${new URLSearchParams({ fromAccountId, amount: apiAmount ?? '', date })}`,
      ),
  });
  const pay = useMutation({
    mutationFn: () =>
      api.post('/finance/transactions/card-payment', {
        cardId: card.id,
        fromAccountId,
        amount: toApiDecimal(amount, amountRule(card.currency), prefilled),
        date,
        statementId: statementId || undefined,
        allowExcess: allowExcess || undefined,
        linkToTransactionId: bankChoice?.kind === 'link' ? bankChoice.id : undefined,
        separateMovement: bankChoice?.kind === 'separate' || undefined,
        idempotencyKey,
      }),
    onSuccess: () => {
      for (const queryKey of [
        queryKeys.statements.all,
        queryKeys.cards.all,
        queryKeys.accounts.all,
        queryKeys.dashboard.all,
        queryKeys.transactions.all,
        queryKeys.calendar.all,
        queryKeys.reportBalances.all,
        queryKeys.budget.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      onDone();
    },
  });

  // A choice belongs to the amount, account and date it was made for; so does a refusal.
  const resetPay = pay.reset;
  useEffect(() => {
    setBankChoice(null);
    resetPay();
  }, [fromAccountId, apiAmount, date, resetPay]);

  // Only the FIN-016 refusal (identified by its code, not by the status alone) is
  // presented by the warning below. Any other 409 keeps its ordinary error message.
  const bankConflict = pay.error instanceof ApiError && pay.error.status === 409 && pay.error.problem.code === 'CARD_PAYMENT_BANK_EXPENSE';
  // The warning is shown only while no choice is made; once one is, a refusal is the form error.
  const bankAlert = bankChoice === null && apiAmount !== null && (bankConflict || (candidates.data ?? []).length > 0);
  const formError = bankConflict && bankAlert ? undefined : (pay.error ?? statements.error);

  // A ticked box alone is easy to leave on: paying beyond what is owed is asked once more (FIN-056).
  const [asking, setAsking] = useState(false);
  const dirty = useIsDirty([fromAccountId, statementChoice, typed, allowExcess, date, bankChoice]);
  return (
    <>
      <FormCard
        dirty={dirty}
        title={t('payment.title', { name: card.name })}
        hint={t('payment.hint')}
        submitLabel={t('payment.submit')}
        pending={pay.isPending}
        error={formError}
        focusOnMount
        onSubmit={() => (allowExcess && apiAmount !== null ? setAsking(true) : pay.mutate())}
        onCancel={onCancel}
      >
        <div className="form-row">
          <SelectField label={t('payment.from')} value={fromAccountId} onChange={setFrom} required>
            <option value="">{t('payment.choose')}</option>
            {sources.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </SelectField>
          <SelectField
            label={t('payment.statement')}
            value={statementId}
            onChange={(id) => {
              setStatement(id);
              setTyped(null);
            }}
          >
            {owing.map((s) => (
              <option key={s.id} value={s.id}>
                {t('payment.statementOption', {
                  closing: formatDate(s.closingDate, locale),
                  outstanding: formatMoney(s.outstanding, s.currency, locale),
                })}
              </option>
            ))}
            {/* "Nothing is owed" is only true once the server has answered. */}
            {owing.length === 0 && (
              <option value="">
                {statements.data
                  ? t('payment.noneOwing')
                  : statements.isError
                    ? t('payment.statementsMissing')
                    : t('payment.loadingStatements')}
              </option>
            )}
          </SelectField>
          <MoneyField
            label={t('payment.amount', { currency: card.currency })}
            hint={t('payment.amountHint')}
            currency={card.currency}
            prefilled={prefilled}
            value={amount}
            onChange={setTyped}
            required
          />
          <TextField label={t('payment.date')} type="date" value={date} onChange={setDate} required />
        </div>
        <label className="row small">
          <input type="checkbox" style={{ width: 'auto' }} checked={allowExcess} onChange={(e) => setAllowExcess(e.target.checked)} />
          {t('payment.allowExcess')}
        </label>
        {bankAlert && (
          <div className="alert alert--warning" role="alert">
            <p>
              {t('payment.bankWarning', { amount: formatMoney(apiAmount, card.currency, locale) })}
              {(candidates.data ?? []).length > 0 ? t('payment.bankCandidatesHint') : t('payment.bankNoCandidatesHint')}
            </p>
            {candidates.data && candidates.isError && <StaleDataAlert />}
            {(candidates.data ?? []).map((c) => (
              <div key={c.id} className="row small">
                <span>
                  {formatDate(c.date, locale)} · {c.description}
                </span>
                <button type="button" onClick={() => setBankChoice({ kind: 'link', id: c.id })}>
                  {t('payment.linkExpense')}
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setBankChoice({ kind: 'separate' })}>
              {t('payment.otherMovement')}
            </button>
          </div>
        )}
        {bankChoice !== null && (
          <p className="small" role="status">
            {bankChoice.kind === 'link' ? t('payment.linkedChoice') : t('payment.separateChoice')}{' '}
            <button type="button" onClick={() => setBankChoice(null)}>
              {t('payment.change')}
            </button>
          </p>
        )}
      </FormCard>
      {/* Outside the form: a dialog's own <form> must not be nested in it. */}
      {asking && apiAmount !== null && (
        <ConfirmDialog
          title={t('confirmExcess.title')}
          confirmLabel={t('confirmExcess.confirm')}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            pay.mutate();
          }}
        >
          <p>{t('confirmExcess.body', { amount: formatMoney(apiAmount, card.currency, locale) })}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
