import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Me } from '../../lib/api';
import { EmptyState, QueryState } from '../../ui';
import { getMailSummary, listMailAccounts, type MailAccountView, type MailSummaryView } from './api';
import { formatMegabytes } from './formatters';
import { MailMessagesSearch } from './MailMessagesSearch';
import { MailCleanupPreview } from './MailCleanupPreview';

export { formatMegabytes } from './formatters';

/** Contas de e-mail ligadas e, por conta, o resumo das mensagens. Só leitura. */
export function MailAccountsPage(_props: { me: Me }) {
  const { t } = useTranslation('mail');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const accounts = useQuery({ queryKey: ['mail', 'accounts'], queryFn: listMailAccounts });
  const summary = useQuery({
    queryKey: ['mail', 'summary', selectedId],
    queryFn: () => getMailSummary(selectedId as string),
    enabled: selectedId !== null,
  });
  const selected = accounts.data?.find((account) => account.id === selectedId) ?? null;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>

      <QueryState query={accounts}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <div className="card table-wrap section-gap-sm">
              <table aria-label={t('listLabel')}>
                <thead>
                  <tr>
                    <th scope="col">{t('columns.account')}</th>
                    <th scope="col">{t('columns.provider')}</th>
                    <th scope="col">{t('columns.status')}</th>
                    <th scope="col">{t('columns.ownerVisible')}</th>
                    <th scope="col">
                      <span className="visually-hidden">{t('columns.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((account) => (
                    <AccountRow key={account.id} account={account} onSummary={() => setSelectedId(account.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </QueryState>

      {selected !== null && (
        <section className="card section-gap-sm" aria-labelledby="mail-summary-title">
          <h2 id="mail-summary-title">{t('summaryTitle', { label: selected.label })}</h2>
          <QueryState query={summary}>{(data) => <SummaryView data={data} />}</QueryState>
          <MailMessagesSearch key={selected.id} accountId={selected.id} />
          <MailCleanupPreview key={selected.id} accountId={selected.id} />
        </section>
      )}
    </>
  );
}

function AccountRow({ account, onSummary }: { account: MailAccountView; onSummary: () => void }) {
  const { t } = useTranslation('mail');
  const connected = account.status === 'CONNECTED';
  return (
    <tr>
      <td>{account.label}</td>
      <td>{t(`provider.${account.provider}`)}</td>
      <td>{t(`status.${account.status}`)}</td>
      <td>{account.ownerVisible ? t('yes') : t('no')}</td>
      <td>
        {connected && (
          <button type="button" className="btn btn-ghost" aria-label={t('viewSummary', { label: account.label })} onClick={onSummary}>
            {t('summaryButton')}
          </button>
        )}
      </td>
    </tr>
  );
}

function SummaryView({ data }: { data: MailSummaryView }) {
  const { t } = useTranslation('mail');
  return (
    <>
      <dl className="grid-stats">
        <div>
          <dt>{t('summary.messages')}</dt>
          <dd>{data.messageCount}</dd>
        </div>
        <div>
          <dt>{t('summary.old')}</dt>
          <dd>{data.oldCount}</dd>
        </div>
        <div>
          <dt>{t('summary.largeAttachments')}</dt>
          <dd>{data.largeAttachmentCount}</dd>
        </div>
      </dl>

      <h3>{t('subscriptions.title')}</h3>
      {data.subscriptionSenders.length === 0 ? (
        <p className="muted small">{t('subscriptions.empty')}</p>
      ) : (
        <div className="table-wrap">
          <table aria-label={t('subscriptions.label')}>
            <thead>
              <tr>
                <th scope="col">{t('subscriptions.columns.sender')}</th>
                <th scope="col">{t('subscriptions.columns.messages')}</th>
                <th scope="col">{t('subscriptions.columns.size')}</th>
              </tr>
            </thead>
            <tbody>
              {data.subscriptionSenders.map((sender) => (
                <tr key={sender.sender}>
                  <td>{sender.sender}</td>
                  <td>{sender.messageCount}</td>
                  <td>{t('megabytes', { value: formatMegabytes(sender.totalBytes) })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
