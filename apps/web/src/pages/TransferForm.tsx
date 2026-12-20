import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, ApiError, NetworkError, type Account, type CardSummary } from '../lib/api';
import { todayIso } from '../lib/format';
import { amountRule, toApiDecimal } from '../lib/amount';
import { generateIdempotencyKey } from '../lib/idempotency';
import { CardPaymentForm } from './CardPaymentForm';
import { DecimalInput } from '../ui';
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
  // O dinheiro não sai de um cartão alimentação; pode entrar (carregamento próprio).
  const sources = accounts.filter((a) => a.type !== 'MEAL_BENEFIT');
  const [fromAccountId, setFrom] = useState('');
  const [toAccountId, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('Transferência');
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');

  // A card as destination is a card payment, not a transfer (C9).
  const targetCard = cards.find((c) => `card:${c.id}` === toAccountId);
  const fromAccount = accounts.find((a) => a.id === fromAccountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const crossCurrency =
    fromAccount && toAccount && fromAccount.currency !== toAccount.currency;
  const [receivedAmount, setReceivedAmount] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/transactions/transfer', {
        fromAccountId,
        toAccountId,
        amount: toApiDecimal(amount, amountRule(fromAccount?.currency ?? 'EUR')),
        currency: fromAccount?.currency ?? 'EUR',
        ...(crossCurrency
          ? { receivedAmount: toApiDecimal(receivedAmount, amountRule(toAccount.currency)), receivedCurrency: toAccount?.currency }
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
        setErrorStatus('error');
      }
    },
  });

  if (targetCard) {
    return (
      <div style={{ marginBottom: 'var(--space-5)' }}>
        <p className="small muted">
          Enviar dinheiro para um cartão é pagar o cartão: abate a dívida e a fatura. Se a conta de origem estiver noutra
          moeda, transfira primeiro para uma conta na moeda do cartão.
        </p>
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

  const dirty =
    fromAccountId !== '' || toAccountId !== '' || amount !== '' || receivedAmount !== '' || description !== 'Transferência';
  return (
    <FormShell
      title="Transferência entre contas"
      dirty={dirty}
      hint="Uma transferência entre contas próprias não é receita nem despesa."
      onSubmit={() => {
        setErrorStatus('pending');
        mutation.mutate();
      }}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: 'Erro de rede', detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="t-from">De</label>
          <select id="t-from" value={fromAccountId} onChange={(e) => setFrom(e.target.value)} required>
            <option value="">Escolher…</option>
            {sources.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-to">Para</label>
          <select id="t-to" value={toAccountId} onChange={(e) => setTo(e.target.value)} required>
            <option value="">Escolher…</option>
            {accounts
              .filter((a) => a.id !== fromAccountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            {cards.length > 0 && (
              <optgroup label="Pagar cartão de crédito">
                {cards.map((c) => (
                  <option key={c.id} value={`card:${c.id}`}>
                    Cartão {c.name} ({c.currency})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-amount">Valor enviado {fromAccount ? `(${fromAccount.currency})` : ''}</label>
          <DecimalInput
            id="t-amount"
            value={amount}
            onChange={setAmount}
            rule={amountRule(fromAccount?.currency ?? 'EUR')}
            required
          />
        </div>
        {crossCurrency && (
          <div className="field">
            <label htmlFor="t-received">Valor recebido ({toAccount?.currency})</label>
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
          <label htmlFor="t-date">Data</label>
          <input id="t-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="t-desc">Descrição</label>
          <input id="t-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
      </div>
    </FormShell>
  );
}
