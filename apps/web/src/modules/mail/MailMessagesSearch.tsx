import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EmptyState, QueryState } from '../../ui';
import { formatMegabytes } from './formatters';
import { searchMailMessages, type MessageFiltersView } from './api';

/**
 * Pesquisa de mensagens de uma conta: só metadados (remetente, assunto, data, tamanho). Nada é
 * apagado nem aberto daqui. A pesquisa corre ao entrar e de novo a cada envio do formulário.
 */
export function MailMessagesSearch({ accountId }: { accountId: string }) {
  const { t, i18n } = useTranslation('mail');
  const [draft, setDraft] = useState<MessageFiltersView>({});
  const [applied, setApplied] = useState<MessageFiltersView>({});

  const listing = useQuery({
    queryKey: ['mail', 'messages', accountId, applied],
    queryFn: () => searchMailMessages(accountId, applied),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApplied(draft);
  };

  return (
    <section className="section-gap-sm" aria-labelledby="mail-search-title">
      <h3 id="mail-search-title">{t('search.title')}</h3>
      <form className="toolbar" onSubmit={submit}>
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
        <label className="check">
          <input
            type="checkbox"
            checked={draft.onlySubscriptions ?? false}
            onChange={(event) => setDraft({ ...draft, onlySubscriptions: event.target.checked })}
          />{' '}
          {t('search.onlySubscriptions')}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.onlyOld ?? false}
            onChange={(event) => setDraft({ ...draft, onlyOld: event.target.checked })}
          />{' '}
          {t('search.onlyOld')}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.onlyLargeAttachments ?? false}
            onChange={(event) => setDraft({ ...draft, onlyLargeAttachments: event.target.checked })}
          />{' '}
          {t('search.onlyLargeAttachments')}
        </label>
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
              <div className="table-wrap">
                <table aria-label={t('search.resultsLabel')}>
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
                        <td>{message.subject}</td>
                        <td>{new Date(message.receivedAt).toLocaleDateString(i18n.language)}</td>
                        <td>{t('megabytes', { value: formatMegabytes(message.sizeBytes) })}</td>
                        <td>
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
