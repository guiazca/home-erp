import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api';
import { ConfirmDialog } from '../../ui';
import { formatMegabytes } from './formatters';
import { previewMailCleanup, trashMailCleanup, type CleanupCriteriaView, type CleanupPlanView, type TrashResultView } from './api';

/**
 * Pré-visualização da limpeza de uma conta e, depois de confirmar o número e o tamanho mostrados,
 * mover essas mensagens para o lixo do Gmail (ADR-0055, emenda de 28/12/2026). Nunca apaga para sempre.
 */
export function MailCleanupPreview({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const [sendersText, setSendersText] = useState('');
  const [olderThanDays, setOlderThanDays] = useState('');
  const [onlyLargeAttachments, setOnlyLargeAttachments] = useState(false);
  const [asking, setAsking] = useState(false);
  const [trashed, setTrashed] = useState<number | null>(null);

  const preview = useMutation<CleanupPlanView, Error, CleanupCriteriaView>({
    mutationFn: (criteria) => previewMailCleanup(accountId, criteria),
    onSuccess: () => setTrashed(null),
  });

  const trash = useMutation<TrashResultView, Error, CleanupPlanView>({
    mutationFn: (plan) =>
      trashMailCleanup(accountId, preview.variables ?? {}, { messageCount: plan.messageCount, totalBytes: plan.totalBytes }),
    onSuccess: (data) => {
      setAsking(false);
      setTrashed(data.trashed);
      preview.reset();
      void queryClient.invalidateQueries({ queryKey: ['mail'] });
    },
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
  const stale = trash.error instanceof ApiError && trash.error.status === 409;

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
        <>
          <p>{t('cleanup.result', { count: result.messageCount, megabytes: formatMegabytes(result.totalBytes) })}</p>
          <button type="button" className="btn btn-danger" onClick={() => setAsking(true)} disabled={trash.isPending}>
            {t('trash.open')}
          </button>
        </>
      )}
      {trash.isError && (
        <p role="alert" className="muted small flush">
          {stale ? t('trash.stale') : t('trash.failed')}
        </p>
      )}
      {trashed !== null && trashed > 0 && <p role="status">{t('trash.done', { count: trashed })}</p>}

      {asking && result && (
        <ConfirmDialog
          title={t('trash.title', { count: result.messageCount })}
          confirmLabel={t('trash.confirm')}
          danger
          busy={trash.isPending}
          onCancel={() => setAsking(false)}
          onConfirm={() => trash.mutate(result)}
        >
          <p>{t('trash.body')}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
