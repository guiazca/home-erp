import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { amountFieldText, amountRule, toApiDecimal } from '../../lib/amount';
import { Button, ErrorAlert, MoneyField } from '../../ui';
import { setTarget, type SetTargetBody, type TrackedItemView } from './api';
import { queryKeys } from '../../lib/query-keys';

/**
 * Edição do preço-alvo de um produto, na moeda do próprio produto. O valor lê-se pela regra
 * comum dos montantes: a vírgula separa decimais e «1.234» são mil duzentos e trinta e quatro.
 */
export function TargetEditor({ item, currency, onDone }: { item: TrackedItemView; currency: string; onDone: () => void }) {
  const { t } = useTranslation('priceTracking');
  const queryClient = useQueryClient();
  // A target kept in another currency is not offered as if it were in this one.
  const prefilled = item.targetCurrency === currency ? amountFieldText(item.targetPrice, currency) : '';
  const [value, setValue] = useState(prefilled);

  const save = useMutation({
    mutationFn: (body: SetTargetBody) => setTarget(item.id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.priceTracking.items() });
      onDone();
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ targetPrice: toApiDecimal(value, amountRule(currency), prefilled), targetCurrency: currency });
      }}
    >
      <MoneyField
        label={t('target.inputLabel', { name: item.name ?? t('unnamed') })}
        currency={currency}
        prefilled={prefilled}
        value={value}
        required
        onChange={setValue}
      />
      <p className="muted small">{t('target.hint')}</p>
      <Button type="submit" busy={save.isPending} busyLabel={t('target.saving')}>
        {t('target.save')}
      </Button>{' '}
      {item.targetPrice && (
        <Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ targetPrice: null, targetCurrency: null })}>
          {t('target.clear')}
        </Button>
      )}{' '}
      <Button variant="secondary" disabled={save.isPending} onClick={onDone}>
        {t('target.cancel')}
      </Button>
      <ErrorAlert error={save.error} />
    </form>
  );
}
