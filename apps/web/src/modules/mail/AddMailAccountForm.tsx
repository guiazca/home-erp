import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, Checkbox, ErrorAlert, TextField } from '../../ui';
import { addGmailAccount, type MailAccountView } from './api';
import { queryKeys } from '../../lib/query-keys';

/** Regista uma conta Gmail de quem está a usar a aplicação. A autorização na Google é o passo seguinte. */
export function AddMailAccountForm({ onAdded }: { onAdded: (account: MailAccountView) => void }) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [ownerVisible, setOwnerVisible] = useState(false);

  const add = useMutation({
    mutationFn: () => addGmailAccount({ label: label.trim(), ownerVisible }),
    onSuccess: (account) => {
      setLabel('');
      setOwnerVisible(false);
      onAdded(account);
    },
    // Also on failure: a lost answer may have left the account on the list.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.mail.accounts() }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate();
  };

  return (
    <form className="card section-gap-sm" onSubmit={submit}>
      <TextField label={t('add.label')} required maxLength={80} value={label} onChange={setLabel} />
      <Checkbox label={t('add.ownerVisible')} checked={ownerVisible} onChange={setOwnerVisible} />
      <Button type="submit" busy={add.isPending} busyLabel={t('add.submitting')}>
        {t('add.submit')}
      </Button>
      <ErrorAlert error={add.error} />
    </form>
  );
}
