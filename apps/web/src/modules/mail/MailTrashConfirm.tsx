import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api';
import { formatMegabytes } from './formatters';
import { confirmMailCleanup, previewMailCleanup, type CleanupCriteriaView, type CleanupPlanView } from './api';

/**
 * Moves messages to the trash in two steps: the preview shows how many messages and megabytes would
 * move, and only the explicit confirmation sends the move. The server repeats the count and size and
 * refuses a change. Nothing is ever deleted for good.
 */
export function MailTrashConfirm({ accountId, criteria, label }: { accountId: string; criteria: CleanupCriteriaView; label: string }) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const [plan, setPlan] = useState<CleanupPlanView | null>(null);

  const preview = useMutation<CleanupPlanView, Error, void>({
    mutationFn: () => previewMailCleanup(accountId, criteria),
    onSuccess: (result) => setPlan(result),
  });

  const trash = useMutation<{ trashed: number }, Error, CleanupPlanView>({
    mutationFn: (confirmed) =>
      confirmMailCleanup(accountId, criteria, { messageCount: confirmed.messageCount, totalBytes: confirmed.totalBytes }),
    onSuccess: () => {
      setPlan(null);
      void queryClient.invalidateQueries({ queryKey: ['mail'] });
    },
  });

  const mismatch = trash.error instanceof ApiError && trash.error.problem.messageCode === 'MAIL_CLEANUP_CONFIRMATION_MISMATCH';

  return (
    <div className="section-gap-sm">
      {plan === null && (
        <button type="button" className="btn btn-ghost" disabled={preview.isPending} onClick={() => preview.mutate()}>
          {label}
        </button>
      )}
      {preview.isError && (
        <p role="alert" className="muted small flush">
          {t('trash.previewFailed')}
        </p>
      )}
      {plan !== null && plan.messageCount === 0 && <p className="muted small">{t('trash.none')}</p>}
      {plan !== null && plan.messageCount > 0 && (
        <div role="group" aria-label={t('trash.confirmLabel')}>
          <p>{t('trash.summary', { count: plan.messageCount, megabytes: formatMegabytes(plan.totalBytes) })}</p>
          <button type="button" className="btn btn-danger" disabled={trash.isPending} onClick={() => trash.mutate(plan)}>
            {t('trash.confirm')}
          </button>{' '}
          <button type="button" className="btn btn-ghost" onClick={() => setPlan(null)}>
            {t('trash.cancel')}
          </button>
        </div>
      )}
      {trash.isSuccess && <p className="muted small">{t('trash.done', { count: trash.data.trashed })}</p>}
      {trash.isError && (
        <p role="alert" className="muted small flush">
          {mismatch ? t('trash.mismatch') : t('trash.failed')}
        </p>
      )}
    </div>
  );
}
