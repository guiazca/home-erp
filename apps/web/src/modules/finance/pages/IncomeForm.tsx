import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, NetworkError, type Account, type Category } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import { amountRule, toApiDecimal } from '../../../lib/amount';
import { generateIdempotencyKey } from '../../../lib/idempotency';
import { Alert, DecimalInput } from '../../../ui';
import { FormShell } from './FormShell';

export function IncomeForm({
  accounts,
  categories,
  defaultCurrency,
  onDone,
}: {
  accounts: Account[];
  categories: Category[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('forms');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');
  const [accountMissing, setAccountMissing] = useState(false);

  const accountCurrency = accounts.find((a) => a.id === accountId)?.currency;

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/finance/transactions/income', {
        accountId,
        categoryId,
        amount: toApiDecimal(amount, amountRule(accountCurrency ?? defaultCurrency)),
        currency: accountCurrency ?? defaultCurrency,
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

  const dirty = amount !== '' || description !== '' || categoryId !== '' || accountId !== '';
  return (
    <FormShell
      title={t('income.title')}
      dirty={dirty}
      focusOnMount
      onSubmit={() => {
        // An income without an account has no currency to be recorded in: refuse it here, not at the server (WEB-07-10).
        if (!accountId) {
          setAccountMissing(true);
          return;
        }
        setAccountMissing(false);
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
      {accountMissing && <Alert>{t('income.accountRequired')}</Alert>}
      <div className="form-row">
        <div className="field">
          <label htmlFor="i-amount">{t('income.amount')}</label>
          <DecimalInput id="i-amount" value={amount} onChange={setAmount} rule={amountRule(accountCurrency ?? defaultCurrency)} required />
        </div>
        <div className="field">
          <label htmlFor="i-desc">{t('income.description')}</label>
          <input id="i-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="i-cat">{t('income.category')}</label>
          <select id="i-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">{t('chooseOption')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="i-acc">{t('income.account')}</label>
          <select id="i-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
            <option value="">{t('chooseOption')}</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="i-date">{t('income.date')}</label>
          <input id="i-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
      </div>
    </FormShell>
  );
}
