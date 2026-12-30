import { useState, type FormEvent } from 'react';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Checkbox, EmptyState, QueryState } from '../../ui';
import { civilDateOf, formatDate } from '../../lib/format';
import { formatMegabytes } from './formatters';
import { MESSAGES_PAGE, nextMessagesOffset, searchMailMessages, type MessageFiltersView } from './api';
import { queryKeys } from '../../lib/query-keys';

/**
 * Pesquisa de mensagens de uma conta: só metadados (remetente, assunto, data, tamanho). Nada é
 * apagado nem aberto daqui. `version` muda quando chegam mensagens, e a pesquisa volta a correr. A pesquisa corre ao entrar e de novo a cada envio do formulário.
 */
export function MailMessagesSearch({ accountId, version }: { accountId: string; version?: string }) {
  const { t } = useTranslation('mail');
  const [draft, setDraft] = useState<MessageFiltersView>({});
  const [applied, setApplied] = useState<MessageFiltersView>({});

  const listing = useInfiniteQuery({
    queryKey: queryKeys.mail.messages(accountId, version, applied),
    queryFn: ({ pageParam }) => searchMailMessages(accountId, { ...applied, offset: pageParam, limit: MESSAGES_PAGE }),
    initialPageParam: 0,
    getNextPageParam: nextMessagesOffset,
    placeholderData: keepPreviousData,
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApplied(draft);
  };

  return (
    <section className="section-gap-sm" aria-labelledby="mail-search-title">
      <h3 id="mail-search-title">{t('search.title')}</h3>
      <form className="section-gap-sm" onSubmit={submit}>
        <label>
          <span className="visually-hidden">{t('search.text')}</span>
          <input
            type="search"
            maxLength={100}
            value={draft.text ?? ''}
            placeholder={t('search.textPlaceholder')}
            aria-label={t('search.text')}
            onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          />
        </label>
        <Checkbox
          label={t('search.onlySubscriptions')}
          checked={draft.onlySubscriptions ?? false}
          onChange={(checked) => setDraft({ ...draft, onlySubscriptions: checked })}
        />
        <Checkbox
          label={t('search.onlyOld')}
          checked={draft.onlyOld ?? false}
          onChange={(checked) => setDraft({ ...draft, onlyOld: checked })}
        />
        <Checkbox
          label={t('search.onlyLargeAttachments')}
          checked={draft.onlyLargeAttachments ?? false}
          onChange={(checked) => setDraft({ ...draft, onlyLargeAttachments: checked })}
        />
        <button type="submit" className="btn btn-ghost">
          {t('search.submit')}
        </button>
      </form>

      <QueryState query={listing}>
        {(data) => {
          const messages = data.pages.flatMap((page) => page.messages);
          const total = data.pages.at(-1)?.total ?? 0;
          return messages.length === 0 ? (
            <EmptyState title={t('search.empty')} />
          ) : (
            <>
              <p className="muted small">{t('search.total', { count: total })}</p>
              <div className="table-wrap table-wrap--reflow">
                <table className="table--reflow" aria-label={t('search.resultsLabel')}>
                  <thead>
                    <tr>
                      <th scope="col">{t('search.columns.sender')}</th>
                      <th scope="col">{t('search.columns.subject')}</th>
                      <th scope="col">{t('search.columns.receivedAt')}</th>
                      <th scope="col">{t('search.columns.size')}</th>
                      <th scope="col">{t('search.columns.flags')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {messages.map((message) => (
                      <tr key={message.providerMessageId}>
                        <td>{message.sender}</td>
                        <td data-label={t('search.columns.subject')}>{message.subject}</td>
                        <td data-label={t('search.columns.receivedAt')}>{formatDate(civilDateOf(message.receivedAt))}</td>
                        <td data-label={t('search.columns.size')}>{t('megabytes', { value: formatMegabytes(message.sizeBytes) })}</td>
                        <td data-label={t('search.columns.flags')}>
                          {[
                            message.isSubscription && t('search.flags.subscription'),
                            message.isOld && t('search.flags.old'),
                            message.hasLargeAttachment && t('search.flags.large'),
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {messages.length < total && (
                <div className="toolbar">
                  <p className="muted small flush">{t('group.partial', { shown: messages.length, total })}</p>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={listing.isFetchingNextPage || listing.isPlaceholderData}
                    onClick={() => void listing.fetchNextPage()}
                  >
                    {t('group.more')}
                  </button>
                </div>
              )}
            </>
          );
        }}
      </QueryState>
    </section>
  );
}
