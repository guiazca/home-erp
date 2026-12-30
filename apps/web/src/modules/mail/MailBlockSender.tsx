import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert } from '../../ui';
import { blockMailSender, listBlockedSenders, unblockMailSender } from './api';
import { queryKeys } from '../../lib/query-keys';

const blockedKey = (accountId: string) => queryKeys.mail.blocked(accountId);

export const useBlockedSenders = (accountId: string) =>
  useQuery({ queryKey: blockedKey(accountId), queryFn: () => listBlockedSenders(accountId) });

export function UnblockButton({ accountId, sender }: { accountId: string; sender: string }) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const unblock = useMutation({
    mutationFn: () => unblockMailSender(accountId, sender),
    onSettled: () => queryClient.invalidateQueries({ queryKey: blockedKey(accountId) }),
  });
  return (
    <>
      <Button variant="secondary" busy={unblock.isPending} onClick={() => unblock.mutate()} aria-label={t('block.undoLabel', { sender })}>
        {t('block.undo')}
      </Button>
      <ErrorAlert error={unblock.error} />
    </>
  );
}

/**
 * Bloquear um remetente: diz antes o que acontece (não é um cancelamento, e o remetente não é avisado)
 * e depois mostra que ficou bloqueado, com a forma de desfazer.
 */
export function MailBlockSender({ accountId, sender }: { accountId: string; sender: string }) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const blocked = useBlockedSenders(accountId);
  const block = useMutation({
    mutationFn: () => blockMailSender(accountId, sender),
    onSettled: () => queryClient.invalidateQueries({ queryKey: blockedKey(accountId) }),
  });

  if (blocked.data?.senders.some((entry) => entry.sender === sender)) {
    return (
      <div className="section-gap-sm">
        <p role="status">{t('block.active', { sender })}</p>
        <UnblockButton accountId={accountId} sender={sender} />
      </div>
    );
  }
  return (
    <div className="section-gap-sm">
      <p className="muted small">{t('block.help')}</p>
      <Button variant="secondary" busy={block.isPending} onClick={() => block.mutate()}>
        {t('block.button', { sender })}
      </Button>
      <ErrorAlert error={block.error ?? blocked.error} />
    </div>
  );
}
