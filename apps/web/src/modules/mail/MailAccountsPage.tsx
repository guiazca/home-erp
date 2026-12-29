import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Me } from '../../lib/api';
import { ConfirmDialog, EmptyState, QueryState } from '../../ui';
import { MailSenderGroup } from './MailSenderGroup';
import { disconnectMailAccount, getMailSummary, listMailAccounts, type MailAccountView, type MailSummaryView } from './api';
import { formatMegabytes } from './formatters';
import { MailMessagesSearch } from './MailMessagesSearch';
import { MailCleanupPreview } from './MailCleanupPreview';
import { MailUnsubscribePreview } from './MailUnsubscribePreview';

export { formatMegabytes } from './formatters';

/** Contas de e-mail ligadas e, por conta, o resumo das mensagens. Só leitura. */
export function MailAccountsPage(_props: { me: Me }) {
  const { t } = useTranslation('mail');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [asking, setAsking] = useState<MailAccountView | null>(null);
  const queryClient = useQueryClient();

  const accounts = useQuery({ queryKey: ['mail', 'accounts'], queryFn: listMailAccounts });
  const summary = useQuery({
    queryKey: ['mail', 'summary', selectedId],
    queryFn: () => getMailSummary(selectedId as string),
    enabled: selectedId !== null,
  });
  const selected = accounts.data?.find((account) => account.id === selectedId) ?? null;
  const disconnect = useMutation({
    mutationFn: (accountId: string) => disconnectMailAccount(accountId),
    onSuccess: (_, accountId) => {
      setAsking(null);
      if (selectedId === accountId) setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: ['mail', 'accounts'] });
    },
  });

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
                    <AccountRow
                      key={account.id}
                      account={account}
                      onSummary={() => setSelectedId(account.id)}
                      onDisconnect={() => setAsking(account)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </QueryState>

      {disconnect.isError && (
        <p role="alert" className="muted small flush">
          {t('disconnect.failed')}
        </p>
      )}

      {asking !== null && (
        <ConfirmDialog
          title={t('disconnect.title', { label: asking.label })}
          confirmLabel={t('disconnect.confirm')}
          danger
          busy={disconnect.isPending}
          onCancel={() => setAsking(null)}
          onConfirm={() => disconnect.mutate(asking.id)}
        >
          <p>{t('disconnect.body')}</p>
        </ConfirmDialog>
      )}

      {selected !== null && (
        <section className="card section-gap-sm" aria-labelledby="mail-summary-title">
          <h2 id="mail-summary-title">{t('summaryTitle', { label: selected.label })}</h2>
          <QueryState query={summary}>{(data) => <SummaryView data={data} accountId={selected.id} />}</QueryState>
          <MailMessagesSearch key={selected.id} accountId={selected.id} />
          <MailCleanupPreview key={selected.id} accountId={selected.id} />
          <MailUnsubscribePreview key={selected.id} accountId={selected.id} />
        </section>
      )}
    </>
  );
}

function AccountRow({ account, onSummary, onDisconnect }: { account: MailAccountView; onSummary: () => void; onDisconnect: () => void }) {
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
          <>
            <button type="button" className="btn btn-ghost" aria-label={t('viewSummary', { label: account.label })} onClick={onSummary}>
              {t('summaryButton')}
            </button>{' '}
            <button
              type="button"
              className="btn btn-ghost"
              aria-label={t('disconnect.buttonLabel', { label: account.label })}
              onClick={onDisconnect}
            >
              {t('disconnect.button')}
            </button>
          </>
        )}
      </td>
    </tr>
  );
}

function SummaryView({ data, accountId }: { data: MailSummaryView; accountId: string }) {
  const { t: tm } = useTranslation('mail');
  const [group, setGroup] = useState<string | null>(null);
  if (group !== null) return <MailSenderGroup accountId={accountId} sender={group} onBack={() => setGroup(null)} />;
  return (
    <>
      <SummaryCounts data={data} />
      <h3>{tm('senders.title')}</h3>
      {data.senders.length === 0 ? (
        <p className="muted small">{tm('senders.empty')}</p>
      ) : (
        <div className="table-wrap">
          <table aria-label={tm('senders.label')}>
            <thead>
              <tr>
                <th scope="col">{tm('senders.columns.sender')}</th>
                <th scope="col">{tm('senders.columns.messages')}</th>
                <th scope="col">{tm('senders.columns.size')}</th>
                <th scope="col">{tm('senders.columns.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.senders.map((sender) => (
                <tr key={sender.sender}>
                  <td>{sender.sender}</td>
                  <td>{sender.messageCount}</td>
                  <td>{tm('megabytes', { value: formatMegabytes(sender.totalBytes) })}</td>
                  <td>
                    <button type="button" className="btn btn-ghost" onClick={() => setGroup(sender.sender)}>
                      {tm('senders.open')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <SubscriptionsTable data={data} />
    </>
  );
}

function SummaryCounts({ data }: { data: MailSummaryView }) {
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
    </>
  );
}

function SubscriptionsTable({ data }: { data: MailSummaryView }) {
  const { t } = useTranslation('mail');
  return (
    <>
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
