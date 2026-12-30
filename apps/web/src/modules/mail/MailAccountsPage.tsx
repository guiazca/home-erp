import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import type { Me } from '../../lib/api';
import { canWrite } from '../../lib/permissions';
import { Alert, ConfirmDialog, EmptyState, ErrorAlert, QueryState, StatCard } from '../../ui';
import { AddMailAccountForm } from './AddMailAccountForm';
import { ConnectGmailDialog } from './ConnectGmailDialog';
import { MailAccountRow } from './MailAccountRow';
import { MailSenderGroup } from './MailSenderGroup';
import { disconnectMailAccount, getMailSummary, listMailAccounts, type MailAccountView, type MailSummaryView } from './api';
import { formatMegabytes } from './formatters';
import { MailMessagesSearch } from './MailMessagesSearch';
import { MailBlockedSenders } from './MailBlockedSenders';
import { MailBatchCleanup } from './MailBatchCleanup';
import { MailUnsubscribePreview } from './MailUnsubscribePreview';
import { queryKeys } from '../../lib/query-keys';

export { formatMegabytes } from './formatters';

const CALLBACK_TONES: Record<string, 'info' | 'warning' | 'error'> = {
  ligado: 'info',
  cancelado: 'warning',
  expirado: 'error',
  falhou: 'error',
  proibido: 'error',
  indisponivel: 'error',
};

/** O que a Google respondeu, trazido no endereço. Sai logo do endereço, para não voltar ao recarregar a página. */
function useGmailCallback(): string | null {
  const [params, setParams] = useSearchParams();
  const [outcome] = useState(() => params.get('gmail'));
  const inAddress = params.has('gmail');
  useEffect(() => {
    if (inAddress) setParams({}, { replace: true });
  }, [inAddress, setParams]);
  return outcome !== null && Object.hasOwn(CALLBACK_TONES, outcome) ? outcome : null;
}

/** Contas de e-mail do agregado: ligar o Gmail, ler, ver o resumo e limpar com confirmação. */
export function MailAccountsPage({ me }: { me: Me }) {
  const { t } = useTranslation('mail');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [asking, setAsking] = useState<MailAccountView | null>(null);
  const [connecting, setConnecting] = useState<MailAccountView | null>(null);
  const callback = useGmailCallback();
  const queryClient = useQueryClient();
  const writable = canWrite(me);

  const accounts = useQuery({
    queryKey: queryKeys.mail.accounts(),
    queryFn: listMailAccounts,
    // The first read of a large mailbox takes many minutes, so the state follows it while it runs.
    refetchInterval: (query) => (query.state.data?.accounts.some((account) => account.syncing) ? 5_000 : false),
  });
  const selected = accounts.data?.accounts.find((account) => account.id === selectedId) ?? null;
  const summary = useQuery({
    // A finished read changes the key, and so the numbers.
    queryKey: queryKeys.mail.summary(selectedId, selected?.lastSyncedAt),
    queryFn: () => getMailSummary(selectedId as string),
    enabled: selected !== null,
    placeholderData: (previous, query) => (query?.queryKey[2] === selectedId ? previous : undefined),
    refetchInterval: selected?.syncing ? 15_000 : false,
  });
  const disconnect = useMutation({
    mutationFn: (accountId: string) => disconnectMailAccount(accountId),
    onSuccess: (_, accountId) => {
      setAsking(null);
      if (selectedId === accountId) setSelectedId(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.mail.accounts() });
    },
  });

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>

      {callback !== null && <Alert tone={CALLBACK_TONES[callback]}>{t(`callback.${callback}`)}</Alert>}
      {accounts.data?.gmailConfigured === false && <Alert tone="warning">{t('notConfigured')}</Alert>}
      {writable && accounts.data?.gmailConfigured && <AddMailAccountForm onAdded={setConnecting} />}

      <QueryState query={accounts}>
        {({ accounts: list, gmailConfigured }) =>
          list.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <div className="card table-wrap table-wrap--reflow section-gap-sm">
              <table className="table--reflow" aria-label={t('listLabel')}>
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
                    <MailAccountRow
                      key={account.id}
                      account={account}
                      writable={writable}
                      gmailConfigured={gmailConfigured}
                      onConnect={() => setConnecting(account)}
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

      {connecting !== null && <ConnectGmailDialog account={connecting} onClose={() => setConnecting(null)} />}

      {asking !== null && (
        <ConfirmDialog
          title={t('disconnect.title', { label: asking.label })}
          confirmLabel={t('disconnect.confirm')}
          danger
          busy={disconnect.isPending}
          onCancel={() => {
            disconnect.reset();
            setAsking(null);
          }}
          onConfirm={() => disconnect.mutate(asking.id)}
        >
          <p>{t('disconnect.body')}</p>
          <ErrorAlert error={disconnect.error} />
        </ConfirmDialog>
      )}

      {selected !== null && (
        <section className="card section-gap-sm" aria-labelledby="mail-summary-title">
          <h2 id="mail-summary-title">{t('summaryTitle', { label: selected.label })}</h2>
          <QueryState query={summary}>
            {(data) => <SummaryView key={selected.id} data={data} accountId={selected.id} writable={writable} />}
          </QueryState>
          {writable && <MailBatchCleanup key={`cleanup-${selected.id}`} accountId={selected.id} />}
          {writable && <MailUnsubscribePreview key={`unsubscribe-${selected.id}`} accountId={selected.id} />}
          <MailBlockedSenders accountId={selected.id} writable={writable} />
          {/* Last: its results fill the page. */}
          <MailMessagesSearch
            key={`search-${selected.id}`}
            accountId={selected.id}
            version={`${selected.lastSyncedAt}:${summary.data?.messageCount}`}
          />
        </section>
      )}
    </>
  );
}

function SummaryView({ data, accountId, writable }: { data: MailSummaryView; accountId: string; writable: boolean }) {
  const { t: tm } = useTranslation('mail');
  const [group, setGroup] = useState<string | null>(null);
  if (group !== null) return <MailSenderGroup accountId={accountId} sender={group} writable={writable} onBack={() => setGroup(null)} />;
  return (
    <>
      {data.limitReached && <Alert tone="warning">{tm('limitReached')}</Alert>}
      <SummaryCounts data={data} />
      <h3>{tm('senders.title')}</h3>
      {data.senders.length === 0 ? (
        <p className="muted small">{tm('senders.empty')}</p>
      ) : (
        <div className="table-wrap table-wrap--reflow">
          <table className="table--reflow" aria-label={tm('senders.label')}>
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
                  <td>{sender.sender || tm('senders.unknown')}</td>
                  <td data-label={tm('senders.columns.messages')}>{sender.messageCount}</td>
                  <td data-label={tm('senders.columns.size')}>{tm('megabytes', { value: formatMegabytes(sender.totalBytes) })}</td>
                  <td>
                    {sender.sender !== '' && (
                      <button type="button" className="btn btn-ghost" onClick={() => setGroup(sender.sender)}>
                        {tm('senders.open')}
                      </button>
                    )}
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
      <div className="grid-stats">
        <StatCard label={t('summary.messages')} value={data.messageCount} />
        <StatCard label={t('summary.old')} value={data.oldCount} />
        <StatCard label={t('summary.largeAttachments')} value={data.largeAttachmentCount} />
      </div>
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
        <div className="table-wrap table-wrap--reflow">
          <table className="table--reflow" aria-label={t('subscriptions.label')}>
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
                  <td data-label={t('subscriptions.columns.messages')}>{sender.messageCount}</td>
                  <td data-label={t('subscriptions.columns.size')}>{t('megabytes', { value: formatMegabytes(sender.totalBytes) })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
