import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, NetworkError, type Account, type CardSummary, type Category } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import { amountRule, toApiDecimal } from '../../../lib/amount';
import { generateIdempotencyKey } from '../../../lib/idempotency';
import { DecimalInput } from '../../../ui';
import { FormShell } from './FormShell';

export function ExpenseForm({
  accounts,
  cards,
  categories,
  defaultCurrency,
  onDone,
}: {
  accounts: Account[];
  cards: CardSummary[];
  categories: Category[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('forms');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [source, setSource] = useState('');
  const [date, setDate] = useState(todayIso());
  const [merchantName, setMerchantName] = useState('');
  // Compra em moeda estrangeira com cartão (issue #2, ADR-0047): só informativa.
  const [originalAmount, setOriginalAmount] = useState('');
  const [originalCurrency, setOriginalCurrency] = useState('');
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');

  // A moeda é a da conta ou do cartão escolhido (nunca a moeda base por omissão).
  const sourceCurrency = source.startsWith('card:')
    ? cards.find((c) => c.id === source.slice(5))?.currency
    : accounts.find((a) => a.id === source)?.currency;

  const isCard = source.startsWith('card:');
  const originalCode = originalCurrency.trim().toUpperCase();
  // Só informativo: o servidor recusa a moeda igual à do cartão e um valor sem moeda (ou o contrário).
  const originalRule = amountRule(originalCode.length === 3 ? originalCode : 'EUR');

  const mutation = useMutation({
    mutationFn: () => {
      return api.post('/finance/transactions/expense', {
        ...(isCard ? { cardId: source.slice(5) } : { accountId: source }),
        categoryId,
        amount: toApiDecimal(amount, amountRule(sourceCurrency ?? defaultCurrency)),
        currency: sourceCurrency ?? defaultCurrency,
        date,
        description,
        merchantName: merchantName || undefined,
        idempotencyKey,
        ...(isCard && originalAmount.trim() !== '' ? { originalAmount: toApiDecimal(originalAmount, originalRule) } : {}),
        ...(isCard && originalCode !== '' ? { originalCurrency: originalCode } : {}),
      });
    },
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

  const dirty =
    amount !== '' ||
    description !== '' ||
    categoryId !== '' ||
    source !== '' ||
    merchantName !== '' ||
    originalAmount !== '' ||
    originalCurrency !== '';
  return (
    <FormShell
      title={t('expense.title')}
      dirty={dirty}
      focusOnMount
      onSubmit={() => {
        setErrorStatus('pending');
        mutation.mutate();
      }}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: t('networkError'), detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="e-amount">
            {sourceCurrency ? t('expense.amountWithCurrency', { currency: sourceCurrency }) : t('expense.amount')}
          </label>
          <DecimalInput
            id="e-amount"
            value={amount}
            onChange={setAmount}
            rule={amountRule(sourceCurrency ?? defaultCurrency)}
            placeholder="0,00"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="e-desc">{t('expense.description')}</label>
          <input id="e-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="e-cat">{t('expense.category')}</label>
          <select id="e-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">{t('chooseOption')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="e-source">{t('expense.paidWith')}</label>
          <select id="e-source" value={source} onChange={(e) => setSource(e.target.value)} required>
            <option value="">{t('chooseOption')}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {cards.map((c) => (
              <option key={c.id} value={`card:${c.id}`}>
                {t('expense.cardOption', { name: c.name })}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="e-date">{t('expense.date')}</label>
          <input id="e-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="e-merchant">{t('expense.merchant')}</label>
          <input id="e-merchant" value={merchantName} onChange={(e) => setMerchantName(e.target.value)} placeholder={t('optional')} />
        </div>
      </div>
      {isCard && (
        <div className="form-row">
          <div className="field">
            <label htmlFor="e-orig-currency">{t('expense.originalCurrency')}</label>
            <input
              id="e-orig-currency"
              value={originalCurrency}
              onChange={(e) => setOriginalCurrency(e.target.value)}
              maxLength={3}
              placeholder="BRL"
              aria-describedby="e-orig-hint"
            />
          </div>
          <div className="field">
            <label htmlFor="e-orig-amount">{t('expense.originalAmount')}</label>
            <DecimalInput
              id="e-orig-amount"
              value={originalAmount}
              onChange={setOriginalAmount}
              rule={originalRule}
              placeholder="0,00"
              aria-describedby="e-orig-hint"
            />
          </div>
          <p id="e-orig-hint" className="small muted">
            {t('expense.originalHint')}
          </p>
        </div>
      )}
    </FormShell>
  );
}
