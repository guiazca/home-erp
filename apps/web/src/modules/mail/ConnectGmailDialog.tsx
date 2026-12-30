import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog, ErrorAlert } from '../../ui';
import { startGmailAuthorization, type MailAccountView } from './api';

/** Replaced in tests: jsdom cannot leave the page. */
export const browser = { goTo: (url: string): void => window.location.assign(url) };

/**
 * O que o titular tem de saber antes de ir ao ecrã da Google (ADR-0055, ponto 3): o que é lido, o que
 * a aplicação pode fazer e o que nunca faz. Só a confirmação pede a autorização.
 */
export function ConnectGmailDialog({ account, onClose }: { account: MailAccountView; onClose: () => void }) {
  const { t } = useTranslation('mail');
  const start = useMutation({
    mutationFn: () => startGmailAuthorization(account.id),
    onSuccess: ({ authorizationUrl }) => browser.goTo(authorizationUrl),
  });

  return (
    <ConfirmDialog
      title={t('connect.title', { label: account.label })}
      confirmLabel={t('connect.confirm')}
      // After the answer the browser is already leaving, so the button stays off.
      busy={start.isPending || start.isSuccess}
      onCancel={onClose}
      onConfirm={() => start.mutate()}
    >
      <p>{t('connect.intro')}</p>
      <ul>
        <li>{t('connect.reads')}</li>
        <li>{t('connect.stores')}</li>
        <li>{t('connect.can')}</li>
        <li>{t('connect.never')}</li>
        <li>{t(account.ownerVisible ? 'connect.ownerSees' : 'connect.ownerInactive')}</li>
      </ul>
      <p className="muted small">{t('connect.unverified')}</p>
      <ErrorAlert error={start.error} />
    </ConfirmDialog>
  );
}
