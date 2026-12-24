import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { setTarget, type TrackedItemView } from './api';

/**
 * Edição do preço-alvo de um produto. O valor vai à API como texto, tal como foi escrito:
 * quem valida o formato é a API, não o ecrã.
 */
export function TargetEditor({ item, onDone }: { item: TrackedItemView; onDone: () => void }) {
  const { t } = useTranslation('priceTracking');
  const queryClient = useQueryClient();
  const [value, setValue] = useState(item.targetPrice ?? '');
  const name = item.name ?? t('unnamed');

  const save = useMutation({
    mutationFn: (body: { targetPrice: string | null; targetCurrency: string | null }) => setTarget(item.id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['price-tracking', 'items'] });
      onDone();
    },
  });

  const currency = item.currency as string;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ targetPrice: value.trim(), targetCurrency: currency });
      }}
    >
      <label>
        {t('target.inputLabel', { name })}
        <input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
      </label>{' '}
      <button type="submit">{t('target.save')}</button>{' '}
      {item.targetPrice && (
        <button type="button" onClick={() => save.mutate({ targetPrice: null, targetCurrency: null })}>
          {t('target.clear')}
        </button>
      )}{' '}
      <button type="button" onClick={onDone}>
        {t('target.cancel')}
      </button>
      {save.isError && <p role="alert">{t('target.saveError')}</p>}
    </form>
  );
}
