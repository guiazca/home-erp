import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Category } from '../../../lib/api';
import {
  newIdempotencyKey,
  type BenefitCard,
  type BenefitMovement,
  type PaymentAccount,
  type PurchasePreview,
} from '../../../lib/benefits';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';
import { formatMoney, todayIso } from '../../../lib/format';
import { ConfirmDialog, ErrorAlert, StaleDataAlert, useIsDirty } from '../../../ui';
import { useBenefitRefresh } from './benefit-refresh';
import { BenefitForm, Field, MoneyInput } from './BenefitForm';
import { queryKeys } from '../../../lib/query-keys';

/** One idempotency key per opened form: retrying the same form never duplicates. */
function useMovement(path: string, body: () => object, onDone: () => void) {
  const refresh = useBenefitRefresh();
  const [idempotencyKey] = useState(newIdempotencyKey);
  return useMutation({
    // `checked` is the body the person was asked about: what is saved is what was confirmed.
    mutationFn: (checked: object | void) => api.post(path, { ...(checked ?? body()), idempotencyKey }),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
}

export function TopUpForm({ card, onDone }: { card: BenefitCard; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const save = useMovement(
    `/finance/benefit-cards/${card.id}/top-ups`,
    () => ({
      amount: toApiDecimal(amount, amountRule(card.currency)),
      date,
      description: description.trim() || undefined,
      validUntil: validUntil || undefined,
    }),
    onDone,
  );
  const dirty = useIsDirty([amount, date, description, validUntil]);
  return (
    <BenefitForm
      dirty={dirty}
      title={t('topUp.title')}
      hint={t('topUp.hint')}
      submit={t('topUp.submit')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="tu-amount" label={t('topUp.amount', { currency: card.currency })}>
        <MoneyInput id="tu-amount" value={amount} onChange={setAmount} currency={card.currency} />
      </Field>
      <Field id="tu-date" label={t('topUp.date')}>
        <input id="tu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      <Field id="tu-desc" label={t('topUp.description')}>
        <input
          id="tu-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={200}
          placeholder={t('topUp.optional')}
        />
      </Field>
      <Field id="tu-valid" label={t('topUp.validUntil')}>
        <input id="tu-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        <p className="small muted">{t('topUp.validUntilHint')}</p>
      </Field>
    </BenefitForm>
  );
}

export function PurchaseForm({ card, locale, onDone }: { card: BenefitCard; locale: string; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [mixed, setMixed] = useState(false);
  const [otherAccountId, setOtherAccount] = useState('');
  const [otherAmount, setOtherAmount] = useState('');

  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  // Which accounts may pay the rest is decided by the API.
  const accounts = useQuery<PaymentAccount[]>({
    queryKey: queryKeys.accounts.benefitPayment(card.id),
    queryFn: () => api.get<PaymentAccount[]>(`/finance/benefit-cards/${card.id}/payment-accounts`),
  });
  const expenseCategories = (categories.data ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);

  const body = () => ({
    amount: toApiDecimal(amount, amountRule(card.currency)),
    date,
    description,
    categoryId,
    otherPayment: mixed ? { accountId: otherAccountId, amount: toApiDecimal(otherAmount, amountRule(card.currency)) } : undefined,
  });
  const save = useMovement(`/finance/benefit-cards/${card.id}/purchases`, body, onDone);
  // The card's balance is restricted value: a purchase above it is accepted by the server (ADR-0017),
  // but the person must say so first. The server says what the card pays and what would be left.
  const check = useMutation({
    mutationFn: async () => {
      const purchase = body();
      const preview = await api.post<PurchasePreview>(`/finance/benefit-cards/${card.id}/purchases/preview`, {
        amount: purchase.amount,
        otherAmount: purchase.otherPayment?.amount,
      });
      return { purchase, preview };
    },
    onSuccess: (checked) => {
      if (checked.preview.overdraws) setOverdraw(checked);
      else save.mutate(checked.purchase);
    },
  });

  const dirty = useIsDirty([amount, date, description, categoryId, mixed, otherAccountId, otherAmount]);

  // Checked here, not by the browser: a `required` select blocks the submit with
  // a tooltip only, and the user never sees why nothing was saved.
  const [categoryMissing, setCategoryMissing] = useState(false);
  const [overdraw, setOverdraw] = useState<{ purchase: object; preview: PurchasePreview } | null>(null);
  const submit = () => {
    if (!categoryId) {
      setCategoryMissing(true);
      return;
    }
    setCategoryMissing(false);
    save.reset();
    check.mutate();
  };

  return (
    <>
      <BenefitForm
        dirty={dirty}
        title={t('purchase.title')}
        hint={t('purchase.hint')}
        submit={t('purchase.submit')}
        pending={check.isPending || save.isPending}
        error={check.error ?? save.error}
        onSubmit={submit}
        onCancel={onDone}
      >
        <Field id="pu-amount" label={t('purchase.total', { currency: card.currency })}>
          <MoneyInput id="pu-amount" value={amount} onChange={setAmount} currency={card.currency} />
        </Field>
        <Field id="pu-desc" label={t('purchase.description')}>
          <input id="pu-desc" value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={200} />
        </Field>
        {categories.data && categories.isError && <StaleDataAlert />}
        <Field id="pu-cat" label={t('purchase.category')}>
          <select
            id="pu-cat"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setCategoryMissing(false);
            }}
            aria-invalid={categoryMissing || undefined}
          >
            <option value="">{t('purchase.choose')}</option>
            {expenseCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
          {categoryMissing && (
            <p className="small negative" role="alert">
              {t('purchase.categoryMissing')}
            </p>
          )}
        </Field>
        <Field id="pu-date" label={t('purchase.date')}>
          <input id="pu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field id="pu-mixed" label={t('purchase.mixed')}>
          <label className="row">
            <input id="pu-mixed" type="checkbox" style={{ width: 'auto' }} checked={mixed} onChange={(e) => setMixed(e.target.checked)} />
            {t('purchase.mixedLabel')}
          </label>
        </Field>
        {mixed && (
          <>
            {accounts.isError && (accounts.data ? <StaleDataAlert /> : <ErrorAlert error={accounts.error} />)}
            <Field id="pu-other-acc" label={t('purchase.otherAccount')}>
              <select id="pu-other-acc" value={otherAccountId} onChange={(e) => setOtherAccount(e.target.value)} required>
                <option value="">{t('purchase.choose')}</option>
                {(accounts.data ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="pu-other-amount" label={t('purchase.otherAmount')}>
              <MoneyInput id="pu-other-amount" value={otherAmount} onChange={setOtherAmount} currency={card.currency} />
            </Field>
          </>
        )}
      </BenefitForm>
      {/* Outside the purchase form: a dialog's own <form> must not be nested in it. */}
      {overdraw && (
        <ConfirmDialog
          title={t('purchase.overdrawTitle')}
          confirmLabel={t('purchase.overdrawConfirm')}
          danger
          onCancel={() => setOverdraw(null)}
          onConfirm={() => {
            setOverdraw(null);
            save.mutate(overdraw.purchase);
          }}
        >
          <p>
            {t('purchase.overdrawBody', {
              balance: formatMoney(overdraw.preview.balance, card.currency, locale),
              after: formatMoney(overdraw.preview.balanceAfter, card.currency, locale),
            })}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

export function ReversalForm({ card, purchase, onDone }: { card: BenefitCard; purchase: BenefitMovement; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const [amount, setAmount] = useState('');
  // Written as the field takes it. Typed exactly, a historical sub-cent residue
  // can be reversed to the last unit, as the API allows.
  const remaining = amountFieldText(purchase.reversibleAmount, card.currency);
  const [date, setDate] = useState(todayIso());
  const save = useMovement(
    `/finance/benefit-cards/${card.id}/purchases/${purchase.transactionId}/reversals`,
    () => ({ amount: toApiDecimal(amount, amountRule(card.currency), remaining), date }),
    onDone,
  );
  const dirty = useIsDirty([amount, date]);
  return (
    <BenefitForm
      dirty={dirty}
      title={t('reversal.title', { description: purchase.description })}
      hint={t('reversal.hint', { max: remaining, currency: card.currency })}
      submit={t('reversal.submit')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="rv-amount" label={t('reversal.amount', { currency: card.currency })}>
        <MoneyInput id="rv-amount" value={amount} onChange={setAmount} currency={card.currency} prefilled={remaining} />
      </Field>
      <Field id="rv-date" label={t('reversal.date')}>
        <input id="rv-date" type="date" value={date} min={purchase.date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
    </BenefitForm>
  );
}
