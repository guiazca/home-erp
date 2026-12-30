import { useTranslation } from 'react-i18next';
import { civilDateOf, formatDate } from '../../lib/format';
import { ErrorAlert } from '../../ui';
import { UnblockButton, useBlockedSenders } from './MailBlockSender';

/** Remetentes bloqueados da conta, com a forma de desfazer. Sem nenhum, não ocupa o ecrã. */
export function MailBlockedSenders({ accountId, writable }: { accountId: string; writable: boolean }) {
  const { t } = useTranslation('mail');
  const blocked = useBlockedSenders(accountId);
  const senders = blocked.data?.senders ?? [];
  if (blocked.isError) return <ErrorAlert error={blocked.error} />;
  if (senders.length === 0) return null;
  return (
    <section className="section-gap-sm" aria-labelledby="mail-blocked-title">
      <h3 id="mail-blocked-title">{t('block.title')}</h3>
      <p className="muted small">{t('block.intro')}</p>
      <div className="table-wrap table-wrap--reflow">
        <table className="table--reflow" aria-labelledby="mail-blocked-title">
          <thead>
            <tr>
              <th scope="col">{t('block.columns.sender')}</th>
              <th scope="col">{t('block.columns.since')}</th>
              {writable && <th scope="col">{t('block.columns.actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {senders.map(({ sender, blockedAt }) => (
              <tr key={sender}>
                <td>{sender}</td>
                <td data-label={t('block.columns.since')}>{formatDate(civilDateOf(blockedAt))}</td>
                {writable && (
                  <td>
                    <UnblockButton accountId={accountId} sender={sender} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
