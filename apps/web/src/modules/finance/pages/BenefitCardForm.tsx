import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import { PersonSelect } from '../../../lib/people';
import { type BenefitCard } from '../../../lib/benefits';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';
import { todayIso } from '../../../lib/format';
import { useIsDirty } from '../../../ui';
import { useBenefitRefresh } from './benefit-refresh';
import { BenefitForm, Field, MoneyInput } from './BenefitForm';

/**
 * Carregamento previsto para a API. Zero significa «sem carregamento previsto»:
 * a API recusa 0, por isso não se envia.
 */
function positiveOrNull(text: string, rule: Parameters<typeof toApiDecimal>[1], prefilled?: string): string | null {
  if (!text) return null;
  const value = toApiDecimal(text, rule, prefilled);
  return /[1-9]/.test(value) ? value : null;
}

/** Create (no `card`) or edit a card. Currency never changes after creation. */
export function CardForm({ me, card, onDone }: { me: Me; card?: BenefitCard; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const refresh = useBenefitRefresh();
  const [name, setName] = useState(card?.name ?? '');
  const [issuerName, setIssuer] = useState(card?.issuerName ?? '');
  const [lastFour, setLastFour] = useState(card?.lastFour ?? '');
  const [holder, setHolder] = useState(card?.holderPersonId ?? '');
  const [currency, setCurrency] = useState(card?.currency ?? me.preferences?.currency ?? me.household.baseCurrency);
  const [country, setCountry] = useState(card?.country ?? me.preferences?.country ?? '');
  const [storedOpening] = useState(() => (card ? amountFieldText(card.openingBalance, card.currency) : ''));
  const [openingBalance, setOpening] = useState(card ? storedOpening : '0');
  const [storedExpected] = useState(() => (card ? amountFieldText(card.expectedTopUp?.amount, card.currency) : ''));
  const [expected, setExpected] = useState(storedExpected);
  const [expectedDay, setExpectedDay] = useState(card?.expectedTopUp?.day?.toString() ?? '');
  const [validityDays, setValidityDays] = useState(card ? String(card.validityAlertDays) : '');
  const canEditOpening = !card || !card.hasMovements;

  const save = useMutation({
    mutationFn: () => {
      const day = expectedDay ? Number.parseInt(expectedDay, 10) : null;
      if (card) {
        return api.patch(`/finance/benefit-cards/${card.id}`, {
          name,
          issuerName: issuerName.trim() || null,
          lastFour: lastFour || null,
          holderPersonId: holder || null,
          expectedTopUpAmount: positiveOrNull(expected, amountRule(card.currency), storedExpected),
          expectedTopUpDay: day,
          // Empty restores the default window (30 days).
          validityAlertDays: validityDays === '' ? null : Number.parseInt(validityDays, 10),
          // Sent only when changed: what is stored is never rewritten by saving something else.
          ...(canEditOpening && openingBalance !== storedOpening
            ? { openingBalance: toApiDecimal(openingBalance, amountRule(card.currency, true)) }
            : {}),
        });
      }
      return api.post('/finance/benefit-cards', {
        name,
        currency: currency.toUpperCase(),
        country: country || undefined,
        issuerName: issuerName.trim() || undefined,
        lastFour: lastFour || undefined,
        holderPersonId: holder || undefined,
        openingBalance: toApiDecimal(openingBalance, amountRule(currency)),
        openingBalanceDate: todayIso(),
        expectedTopUpAmount: positiveOrNull(expected, amountRule(currency)) ?? undefined,
        expectedTopUpDay: day ?? undefined,
        validityAlertDays: validityDays === '' ? undefined : Number.parseInt(validityDays, 10),
      });
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const dirty = useIsDirty([name, issuerName, lastFour, holder, currency, country, openingBalance, expected, expectedDay, validityDays]);
  return (
    <BenefitForm
      dirty={dirty}
      title={card ? t('cardForm.editTitle') : t('cardForm.createTitle')}
      hint={t('cardForm.hint')}
      submit={card ? t('cardForm.save') : t('cardForm.create')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="bc-name" label={t('cardForm.name')}>
        <input id="bc-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
      </Field>
      <Field id="bc-issuer" label={t('cardForm.issuer')}>
        <input id="bc-issuer" value={issuerName} onChange={(e) => setIssuer(e.target.value)} maxLength={100} />
      </Field>
      <Field id="bc-last4" label={t('cardForm.lastFour')}>
        <input
          id="bc-last4"
          value={lastFour}
          onChange={(e) => setLastFour(e.target.value)}
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          placeholder={t('cardForm.optional')}
        />
      </Field>
      <PersonSelect label={t('cardForm.holder')} value={holder} onChange={setHolder} />
      {!card && (
        <>
          <Field id="bc-currency" label={t('cardForm.currency')}>
            <input
              id="bc-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              required
              pattern="[A-Za-z]{3}"
              maxLength={3}
            />
          </Field>
          <Field id="bc-country" label={t('cardForm.country')}>
            <input id="bc-country" value={country} onChange={(e) => setCountry(e.target.value)} pattern="[A-Za-z]{2}" maxLength={2} />
          </Field>
        </>
      )}
      {canEditOpening && (
        <Field id="bc-opening" label={t('cardForm.opening')}>
          <MoneyInput
            id="bc-opening"
            value={openingBalance}
            onChange={setOpening}
            currency={card?.currency ?? currency}
            signed={Boolean(card)}
            prefilled={card ? storedOpening : undefined}
          />
        </Field>
      )}
      <Field id="bc-expected" label={t('cardForm.expected')}>
        <MoneyInput
          id="bc-expected"
          value={expected}
          onChange={setExpected}
          currency={card?.currency ?? currency}
          prefilled={card ? storedExpected : undefined}
          required={false}
        />
      </Field>
      <Field id="bc-day" label={t('cardForm.expectedDay')}>
        <input id="bc-day" type="number" min={1} max={31} value={expectedDay} onChange={(e) => setExpectedDay(e.target.value)} />
      </Field>
      <Field id="bc-validity-days" label={t('cardForm.validityDays')}>
        <input
          id="bc-validity-days"
          type="number"
          min={0}
          max={365}
          step={1}
          placeholder="30"
          value={validityDays}
          onChange={(e) => setValidityDays(e.target.value)}
        />
      </Field>
    </BenefitForm>
  );
}
