import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ErrorAlert } from '../../ui';
import { formatMegabytes } from './formatters';
import { getMailMessageText, searchMailMessages, type MailMessageView, type MessageTextView } from './api';
import { MailTrashConfirm } from './MailTrashConfirm';

/**
 * One sender's group: its messages with their details. A message can be read (text shown as plain
 * text, never as markup) and moved to the trash one at a time, or the whole group at once.
 */
export function MailSenderGroup({
  accountId,
  sender,
  writable,
  onBack,
}: {
  accountId: string;
  sender: string;
  writable: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation('mail');
  const [openId, setOpenId] = useState<string | null>(null);
  const [readingId, setReadingId] = useState<string | null>(null);

  const listing = useQuery({
    queryKey: ['mail', 'group', accountId, sender],
    queryFn: () => searchMailMessages(accountId, { text: sender }),
  });
  // The search matches sender or subject; only the exact sender belongs to this group.
  const messages = (listing.data?.messages ?? []).filter((message) => message.sender === sender);

  const reader = useMutation<MessageTextView, Error, string>({
    mutationFn: (id) => getMailMessageText(accountId, id),
    onSuccess: (_, id) => setReadingId(id),
  });

  return (
    <section className="section-gap-sm" aria-labelledby="mail-group-title">
      <div className="toolbar">
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          {t('group.back')}
        </button>
      </div>
      <h3 id="mail-group-title">{t('group.title', { sender })}</h3>

      {listing.isLoading && <p className="muted small">{t('group.loading')}</p>}
      {listing.isError && (
        <p role="alert" className="muted small flush">
          {t('group.failed')}
        </p>
      )}
      {listing.data && messages.length === 0 && <p className="muted small">{t('group.empty')}</p>}

      {messages.length > 0 && (
        <>
          {writable && <MailTrashConfirm accountId={accountId} criteria={{ senders: [sender] }} label={t('group.trashAll')} />}
          <div className="table-wrap table-wrap--reflow">
            <table className="table--reflow" aria-label={t('group.label')}>
              <thead>
                <tr>
                  <th scope="col">{t('group.columns.subject')}</th>
                  <th scope="col">{t('group.columns.date')}</th>
                  <th scope="col">{t('group.columns.size')}</th>
                  <th scope="col">{t('group.columns.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {messages.map((message) => (
                  <MessageRow
                    key={message.providerMessageId}
                    accountId={accountId}
                    message={message}
                    writable={writable}
                    open={openId === message.providerMessageId}
                    onToggle={() => setOpenId(openId === message.providerMessageId ? null : message.providerMessageId)}
                    onRead={() => reader.mutate(message.providerMessageId)}
                    reading={reader.isPending && reader.variables === message.providerMessageId}
                    text={readingId === message.providerMessageId ? reader.data : undefined}
                    readError={reader.variables === message.providerMessageId ? reader.error : null}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {listing.data && listing.data.total > listing.data.messages.length && (
            <p className="muted small">{t('group.partial', { shown: listing.data.messages.length, total: listing.data.total })}</p>
          )}
        </>
      )}
    </section>
  );
}

interface MessageRowProps {
  accountId: string;
  message: MailMessageView;
  writable: boolean;
  open: boolean;
  onToggle: () => void;
  onRead: () => void;
  reading: boolean;
  text: MessageTextView | undefined;
  readError: Error | null;
}

function MessageRow({ accountId, message, writable, open, onToggle, onRead, reading, text, readError }: MessageRowProps) {
  const { t } = useTranslation('mail');
  return (
    <>
      <tr>
        <td>{message.subject || t('group.noSubject')}</td>
        <td data-label={t('group.columns.date')}>{new Date(message.receivedAt).toLocaleDateString('pt-PT')}</td>
        <td data-label={t('group.columns.size')}>
          {t('megabytes', { value: formatMegabytes(message.sizeBytes) })}
          {message.hasAttachments && <span className="muted small"> · {t('group.attachments')}</span>}
        </td>
        <td>
          <button type="button" className="btn btn-ghost" aria-expanded={open} onClick={onToggle}>
            {open ? t('group.close') : t('group.open')}
          </button>
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={4}>
            {text === undefined && !reading && (
              <button type="button" className="btn btn-ghost" onClick={onRead}>
                {t('group.read')}
              </button>
            )}
            {reading && <p className="muted small">{t('group.loading')}</p>}
            {readError !== null && <ErrorAlert error={readError} />}
            {text !== undefined && (
              <>
                {text.text.length === 0 ? <p className="muted small">{t('group.noText')}</p> : <pre className="mail-text">{text.text}</pre>}
                {text.truncated && <p className="muted small">{t('group.truncated')}</p>}
              </>
            )}
            {writable && (
              <MailTrashConfirm accountId={accountId} criteria={{ messageIds: [message.providerMessageId] }} label={t('group.trashOne')} />
            )}
          </td>
        </tr>
      )}
    </>
  );
}
