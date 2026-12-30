import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert, TextField } from '../../ui';
import { addTrackedItem } from './api';
import { queryKeys } from '../../lib/query-keys';

/** Passa a acompanhar o produto de um endereço. A validação do endereço é da API. */
export function AddItemForm() {
  const { t } = useTranslation('priceTracking');
  const queryClient = useQueryClient();
  const [url, setUrl] = useState('');

  const add = useMutation({
    mutationFn: addTrackedItem,
    onSuccess: () => setUrl(''),
    // Also on failure: a lost answer may have left the product on the list.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.priceTracking.items() }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate(url.trim());
  };

  return (
    <form className="card section-gap-sm" onSubmit={submit}>
      <TextField label={t('add.url')} type="url" required value={url} onChange={setUrl} />
      <Button type="submit" busy={add.isPending} busyLabel={t('add.submitting')}>
        {t('add.submit')}
      </Button>
      {add.isSuccess && <p role="status">{t(`add.${add.data.status}`)}</p>}
      <ErrorAlert error={add.error} />
    </form>
  );
}
