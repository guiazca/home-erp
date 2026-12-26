import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, NetworkError, type Account, type CardSummary } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import { amountRule, toApiDecimal } from '../../../lib/amount';
import { generateIdempotencyKey } from '../../../lib/idempotency';
import { CardPaymentForm } from './CardPaymentForm';
import { DecimalInput, useIsDirty } from '../../../ui';
import { FormShell } from './FormShell';

export function TransferForm({
  accounts,
  cards,
  locale,
  onDone,
}: {
  accounts: Account[];
  cards: CardSummary[];
  locale: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('transfers');
  // O dinheiro não sai de um cartão alimentação; pode entrar (carregamento próprio).
  const sources = accounts.filter((a) => a.type !== 'MEAL_BENEFIT');
  const [fromAccountId, setFrom] = useState('');
  const [toAccountId, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState(() => t('form.defaultDescription'));
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');

  // A card as destination is a card payment, not a transfer (C9).
  const targetCard = cards.find((c) => `card:${c.id}` === toAccountId);
  const fromAccount = accounts.find((a) => a.id === fromAccountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const crossCurrency = fromAccount && toAccount && fromAccount.currency !== toAccount.currency;
  const [receivedAmount, setReceivedAmount] = useState('');
  // Both accounts must be chosen before anything is sent: the currency comes from the source account.
  const canSend = fromAccount !== undefined && toAccount !== undefined;
  // Choosing the destination account as the source would leave a stale destination behind (WEB-08-08).
  const chooseFrom = (id: string) => {
    setFrom(id);
    if (id !== '' && id === toAccountId) setTo('');
  };
  // Every field that the person can change counts; the first render is the saved baseline (WEB-08-10).
  const dirty = useIsDirty([fromAccountId, toAccountId, amount, receivedAmount, date, description]);

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/finance/transactions/transfer', {
        fromAccountId,
        toAccountId,
        amount: toApiDecimal(amount, amountRule(fromAccount?.currency ?? '')),
        currency: fromAccount?.currency ?? '',
        ...(crossCurrency
          ? { receivedAmount: toApiDecimal(receivedAmount, amountRule(toAccount.currency)), receivedCurrency: toAccount.currency }
          : {}),
        date,
        description,
        idempotencyKey,
      }),
    onSuccess: () => {
      setErrorStatus('idle');
      onDone();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setErrorStatus('uncertain');
      } else {
        // A definite refusal (4xx) stored nothing: a corrected retry is a new request with a new key.
        // A lost connection or a 5xx keeps the key, so a retry of the same request is not applied twice.
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) setIdempotencyKey(generateIdempotencyKey());
        setErrorStatus('error');
      }
    },
  });

  if (targetCard) {
    return (
      <div style={{ marginBottom: 'var(--space-5)' }}>
        <p className="small muted">{t('form.cardPaymentHint')}</p>
        <CardPaymentForm
          key={targetCard.id}
          card={targetCard}
          accounts={accounts}
          locale={locale}
          initialFromAccountId={fromAccount?.currency === targetCard.currency ? fromAccountId : undefined}
          onDone={onDone}
          onCancel={() => setTo('')}
        />
      </div>
    );
  }

  return (
    <FormShell
      title={t('form.title')}
      dirty={dirty}
      focusOnMount
      hint={t('form.hint')}
      onSubmit={() => {
        if (!canSend) return;
        setErrorStatus('pending');
        mutation.mutate();
      }}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: t('form.networkError'), detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="t-from">{t('form.from')}</label>
          <select id="t-from" value={fromAccountId} onChange={(e) => chooseFrom(e.target.value)} required>
            <option value="">{t('form.choose')}</option>
            {sources.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-to">{t('form.to')}</label>
          <select id="t-to" value={toAccountId} onChange={(e) => setTo(e.target.value)} required>
            <option value="">{t('form.choose')}</option>
            {accounts
              .filter((a) => a.id !== fromAccountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            {cards.length > 0 && (
              <optgroup label={t('form.cardGroup')}>
                {cards.map((c) => (
                  <option key={c.id} value={`card:${c.id}`}>
                    {t('form.cardOption', { name: c.name, currency: c.currency })}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-amount">
            {fromAccount ? t('form.amountSentIn', { currency: fromAccount.currency }) : t('form.amountSent')}
          </label>
          <DecimalInput id="t-amount" value={amount} onChange={setAmount} rule={amountRule(fromAccount?.currency ?? 'EUR')} required />
        </div>
        {crossCurrency && (
          <div className="field">
            <label htmlFor="t-received">{t('form.amountReceived', { currency: toAccount?.currency })}</label>
            <DecimalInput
              id="t-received"
              value={receivedAmount}
              onChange={setReceivedAmount}
              rule={amountRule(toAccount?.currency ?? 'EUR')}
              required
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="t-date">{t('form.date')}</label>
          <input id="t-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="t-desc">{t('form.description')}</label>
          <input id="t-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
      </div>
    </FormShell>
  );
}
