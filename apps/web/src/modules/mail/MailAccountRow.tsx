import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../lib/format';
import { Button, Checkbox, ErrorAlert } from '../../ui';
import { requestMailSync, setMailOwnerVisible, type MailAccountView } from './api';
import { queryKeys } from '../../lib/query-keys';

interface MailAccountRowProps {
  account: MailAccountView;
  writable: boolean;
  gmailConfigured: boolean;
  onConnect: () => void;
  onSummary: () => void;
  onDisconnect: () => void;
}

/** Uma conta, com o seu estado real: por autorizar, a ler, lida, ou o que impede a leitura. */
export function MailAccountRow({ account, writable, gmailConfigured, onConnect, onSummary, onDisconnect }: MailAccountRowProps) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.mail.accounts() });
  const sync = useMutation({ mutationFn: () => requestMailSync(account.id), onSettled: refresh });
  const visibility = useMutation({ mutationFn: (visible: boolean) => setMailOwnerVisible(account.id, visible), onSettled: refresh });

  const { label } = account;
  const usable = writable && gmailConfigured && account.provider === 'GMAIL';
  const needsHolder = !account.authorized || account.syncError === 'RECONNECT';

  return (
    <tr>
      <td>
        {label}
        {account.providerAccountRef && <div className="small muted">{account.providerAccountRef}</div>}
      </td>
      <td data-label={t('columns.provider')}>{t(`provider.${account.provider}`)}</td>
      <td data-label={t('columns.status')}>
        <AccountStatus account={account} />
      </td>
      <td data-label={t('columns.ownerVisible')}>
        {writable && account.isHolder ? (
          <Checkbox
            label={t('ownerVisible', { label })}
            checked={visibility.isPending ? visibility.variables : account.ownerVisible}
            disabled={visibility.isPending}
            onChange={(visible) => visibility.mutate(visible)}
          />
        ) : (
          t(account.ownerVisible ? 'yes' : 'no')
        )}
      </td>
      <td>
        {usable && account.isHolder && needsHolder && (
          <Button onClick={onConnect} aria-label={t('connect.buttonLabel', { label })}>
            {t(account.authorized ? 'connect.again' : 'connect.button')}
          </Button>
        )}{' '}
        {account.authorized && (
          <Button variant="secondary" onClick={onSummary} aria-label={t('viewSummary', { label })}>
            {t('summaryButton')}
          </Button>
        )}{' '}
        {usable && !needsHolder && (
          <Button
            variant="secondary"
            onClick={() => sync.mutate()}
            disabled={sync.isPending || (account.syncing && account.syncError === null)}
            aria-label={t('sync.buttonLabel', { label })}
          >
            {t('sync.button')}
          </Button>
        )}{' '}
        {writable && (
          <Button variant="secondary" onClick={onDisconnect} aria-label={t('disconnect.buttonLabel', { label })}>
            {t('disconnect.button')}
          </Button>
        )}
        <ErrorAlert error={sync.error ?? visibility.error} />
      </td>
    </tr>
  );
}

function AccountStatus({ account }: { account: MailAccountView }) {
  const { t } = useTranslation('mail');
  if (account.provider !== 'GMAIL') return <>{t('state.unsupported')}</>;
  if (!account.authorized) return <>{t('state.toAuthorize')}</>;
  return (
    <>
      {account.syncError !== null && <div>{t(`state.${account.syncError}`)}</div>}
      {account.syncError === null && account.syncing && <div>{t('state.syncing')}</div>}
      {account.lastSyncedAt !== null ? (
        <div className="small muted">{t('state.lastSynced', { when: formatDateTime(account.lastSyncedAt) })}</div>
      ) : (
        !account.syncing && account.syncError === null && t('state.waiting')
      )}
    </>
  );
}
