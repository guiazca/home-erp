import { useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Checkbox, EmptyState, QueryState } from '../../ui';
import { civilDateOf, formatDate } from '../../lib/format';
import { formatMegabytes } from './formatters';
import { searchMailMessages, type MessageFiltersView } from './api';
import { queryKeys } from '../../lib/query-keys';

/**
 * Pesquisa de mensagens de uma conta: só metadados (remetente, assunto, data, tamanho). Nada é
 * apagado nem aberto daqui. `version` muda quando chegam mensagens, e a pesquisa volta a correr. A pesquisa corre ao entrar e de novo a cada envio do formulário.
 */
export function MailMessagesSearch({ accountId, version }: { accountId: string; version?: string }) {
  const { t } = useTranslation('mail');
  const [draft, setDraft] = useState<MessageFiltersView>({});
  const [applied, setApplied] = useState<MessageFiltersView>({});

  const listing = useQuery({
    queryKey: queryKeys.mail.messages(accountId, version, applied),
    queryFn: () => searchMailMessages(accountId, applied),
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
        {(data) =>
          data.messages.length === 0 ? (
            <EmptyState title={t('search.empty')} />
          ) : (
            <>
              <p className="muted small">{t('search.total', { count: data.total })}</p>
              {data.messages.length < data.total && (
                <p className="muted small">{t('search.truncated', { shown: data.messages.length, total: data.total })}</p>
              )}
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
                    {data.messages.map((message) => (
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
            </>
          )
        }
      </QueryState>
    </section>
  );
}
