import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type CardSummary, type Category } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import { amountRule, installmentPreview, toApiDecimal } from '../../../lib/amount';
import { generateIdempotencyKey } from '../../../lib/idempotency';
import { DecimalInput } from '../../../ui';
import { FormShell } from './FormShell';

export function InstallmentForm({
  cards,
  categories,
  defaultCurrency,
  onDone,
}: {
  cards: CardSummary[];
  categories: Category[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('cards');
  const [cardId, setCardId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [totalAmount, setTotal] = useState('');
  const [installmentCount, setCount] = useState('10');
  const [description, setDescription] = useState('');
  const [purchaseDate, setDate] = useState(todayIso());
  const [firstStatementMonth, setFirstMonth] = useState('');
  // One key per opened form: a repeated request records one plan, not two.
  const [idempotencyKey] = useState(generateIdempotencyKey);
  const [errorStatus, setErrorStatus] = useState<'idle' | 'error' | 'uncertain'>('idle');

  const cardCurrency = cards.find((c) => c.id === cardId)?.currency;

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/finance/transactions/installment-purchase', {
        cardId,
        categoryId,
        totalAmount: toApiDecimal(totalAmount, amountRule(cardCurrency ?? defaultCurrency)),
        // eslint-disable-next-line no-restricted-syntax -- número de prestações, não é montante
        installmentCount: Number(installmentCount),
        currency: cardCurrency ?? defaultCurrency,
        purchaseDate,
        description,
        firstStatementMonth: firstStatementMonth || undefined,
        idempotencyKey,
      }),
    onSuccess: onDone,
    // 409: this form already recorded a purchase with other data. Sending again is not offered.
    onError: (error) => setErrorStatus(error instanceof ApiError && error.status === 409 ? 'uncertain' : 'error'),
  });

  const preview = installmentPreview(totalAmount, installmentCount, cardCurrency ?? defaultCurrency);

  const dirty = cardId !== '' || categoryId !== '' || totalAmount !== '' || description !== '' || firstStatementMonth !== '';
  return (
    <FormShell
      title={t('installment.title')}
      dirty={dirty}
      focusOnMount
      hint={t('installment.hint')}
      onSubmit={() => mutation.mutate()}
      pending={mutation.isPending}
      error={mutation.error instanceof ApiError ? mutation.error.problem : null}
      status={errorStatus}
    >
      {cards.length === 0 && (
        <div className="alert alert--error" role="alert">
          {t('installment.noCards')}
        </div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="p-card">{t('installment.card')}</label>
          <select id="p-card" value={cardId} onChange={(e) => setCardId(e.target.value)} required>
            <option value="">{t('installment.choose')}</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-total">{t('installment.total')}</label>
          <DecimalInput id="p-total" value={totalAmount} onChange={setTotal} rule={amountRule(cardCurrency ?? defaultCurrency)} required />
        </div>
        <div className="field">
          <label htmlFor="p-count">{t('installment.count')}</label>
          <input
            id="p-count"
            type="number"
            min={1}
            max={120}
            value={installmentCount}
            onChange={(e) => setCount(e.target.value)}
            required
            aria-describedby="p-preview"
          />
          {preview && (
            <span id="p-preview" className="small muted">
              {t('installment.perInstallment', { amount: preview })}
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor="p-cat">{t('installment.category')}</label>
          <select id="p-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">{t('installment.choose')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-desc">{t('installment.description')}</label>
          <input id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="p-date">{t('installment.purchaseDate')}</label>
          <input id="p-date" type="date" value={purchaseDate} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="p-first">{t('installment.firstStatement')}</label>
          <input
            id="p-first"
            type="month"
            value={firstStatementMonth}
            onChange={(e) => setFirstMonth(e.target.value)}
            aria-describedby="p-first-hint"
          />
          <span id="p-first-hint" className="small muted">
            {t('installment.firstStatementHint')}
          </span>
        </div>
      </div>
    </FormShell>
  );
}
