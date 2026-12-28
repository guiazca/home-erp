import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatMegabytes } from './formatters';
import { previewMailCleanup, type CleanupCriteriaView, type CleanupPlanView } from './api';

/**
 * Pré-visualização da limpeza de uma conta: mostra o que seria movido para o lixo. Não altera nada
 * e não chama o fornecedor; a confirmação ainda não existe.
 */
export function MailCleanupPreview({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail');
  const [sendersText, setSendersText] = useState('');
  const [olderThanDays, setOlderThanDays] = useState('');
  const [onlyLargeAttachments, setOnlyLargeAttachments] = useState(false);

  const preview = useMutation<CleanupPlanView, Error, CleanupCriteriaView>({
    mutationFn: (criteria) => previewMailCleanup(accountId, criteria),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const senders = sendersText
      .split(',')
      .map((sender) => sender.trim())
      .filter((sender) => sender.length > 0);
    const days = /^\d+$/.test(olderThanDays.trim()) ? parseInt(olderThanDays.trim(), 10) : NaN;
    preview.mutate({
      senders: senders.length > 0 ? senders : undefined,
      olderThanDays: days >= 1 && days <= 3650 ? days : undefined,
      onlyLargeAttachments: onlyLargeAttachments || undefined,
    });
  };

  const result = preview.data;

  return (
    <section className="section-gap-sm" aria-labelledby="mail-cleanup-title">
      <h3 id="mail-cleanup-title">{t('cleanup.title')}</h3>
      <p className="muted small">{t('cleanup.intro')}</p>
      <form className="toolbar" onSubmit={submit}>
        <label>
          <span>{t('cleanup.senders')}</span>
          <input type="text" value={sendersText} onChange={(event) => setSendersText(event.target.value)} />
        </label>
        <label>
          <span>{t('cleanup.olderThanDays')}</span>
          <input type="number" min={1} max={3650} value={olderThanDays} onChange={(event) => setOlderThanDays(event.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={onlyLargeAttachments} onChange={(event) => setOnlyLargeAttachments(event.target.checked)} />{' '}
          {t('cleanup.onlyLargeAttachments')}
        </label>
        <button type="submit" className="btn btn-ghost" disabled={preview.isPending}>
          {t('cleanup.submit')}
        </button>
      </form>

      {preview.isError && (
        <p role="alert" className="muted small flush">
          {t('cleanup.failed')}
        </p>
      )}
      {result && result.messageCount === 0 && <p className="muted small">{t('cleanup.none')}</p>}
      {result && result.messageCount > 0 && (
        <p>{t('cleanup.result', { count: result.messageCount, megabytes: formatMegabytes(result.totalBytes) })}</p>
      )}
    </section>
  );
}
