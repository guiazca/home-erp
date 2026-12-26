import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, NetworkError, type Category, type Transaction } from '../../../lib/api';
import { amountFieldText, amountRule, sameDecimal, toApiDecimal } from '../../../lib/amount';
import { Button, DecimalInput, useIsDirty } from '../../../ui';
import { FormShell } from './FormShell';

/**
 * Only an expense paid from one bank account, with no installment, refund or cancellation,
 * can be corrected here. The server decides too; this only hides what it would refuse.
 */
export function canCorrect(tx: Transaction): boolean {
  return (
    tx.kind === 'EXPENSE' &&
    tx.status !== 'CANCELLED' &&
    tx.installment === null &&
    tx.accounts.length === 1 &&
    tx.accounts[0]?.kind === 'ASSET' &&
    sameDecimal(tx.refundLinked, '0')
  );
}

/** Replaces an expense by a corrected one: the original is cancelled with the reason, the new one posted. */
export function CorrectExpenseForm({
  transaction,
  categories,
  onDone,
  onCancel,
}: {
  transaction: Transaction;
  categories: Category[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('transactions');
  const currency = transaction.currency;
  const [amount, setAmount] = useState(amountFieldText(transaction.amount, currency));
  const [description, setDescription] = useState(transaction.description);
  const [categoryId, setCategoryId] = useState(transaction.category?.id ?? '');
  const [date, setDate] = useState(transaction.date.slice(0, 10));
  const [merchantName, setMerchantName] = useState(transaction.merchant ?? '');
  const [reason, setReason] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      api.post(`/finance/transactions/${transaction.id}/correct`, {
        accountId: transaction.accounts[0]?.id,
        categoryId,
        amount: toApiDecimal(amount, amountRule(currency)),
        currency,
        date,
        description,
        merchantName: merchantName.trim() || undefined,
        reason,
      }),
    onSuccess: () => onDone(),
  });
  // Derived from the mutation, so it cannot disagree with it. A 409 leaves the result uncertain.
  const errorStatus = mutation.isPending
    ? 'pending'
    : mutation.isError
      ? mutation.error instanceof ApiError && mutation.error.status === 409
        ? 'uncertain'
        : 'error'
      : 'idle';

  // Senior review (WEB-05-01): every editable field counts, not only amount, description and reason.
  // The first render is the baseline.
  const dirty = useIsDirty([amount, description, categoryId, date, merchantName, reason]);

  return (
    <FormShell
      title={t('correct.title', { description: transaction.description })}
      hint={t('correct.hint')}
      dirty={dirty}
      focusOnMount
      onSubmit={() => mutation.mutate()}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: t('correct.networkError'), detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="c-amount">{t('correct.amount', { currency })}</label>
          <DecimalInput id="c-amount" value={amount} onChange={setAmount} rule={amountRule(currency)} placeholder="0,00" required />
        </div>
        <div className="field">
          <label htmlFor="c-date">{t('correct.date')}</label>
          <input id="c-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="c-desc">{t('correct.description')}</label>
          <input id="c-desc" value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={200} />
        </div>
        <div className="field">
          <label htmlFor="c-cat">{t('correct.category')}</label>
          <select id="c-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">{t('correct.chooseCategory')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="c-merchant">{t('correct.merchant')}</label>
          <input id="c-merchant" value={merchantName} onChange={(e) => setMerchantName(e.target.value)} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="c-reason">{t('correct.reasonLabel')}</label>
          <input id="c-reason" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        </div>
      </div>
      <div className="row">
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('correct.cancel')}
        </Button>
      </div>
    </FormShell>
  );
}
