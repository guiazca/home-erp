import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, ErrorAlert } from '../../ui';
import { formatMegabytes } from './formatters';
import { confirmMailCleanup, previewMailCleanup, type CleanupCriteriaView, type CleanupPlanView } from './api';
import { queryKeys } from '../../lib/query-keys';

/**
 * Moves messages to the trash in two steps: the preview shows how many messages and megabytes would
 * move, and only the explicit confirmation sends the move. The server repeats the count and size and
 * refuses a change. Nothing is ever deleted for good.
 */
export function MailTrashConfirm({ accountId, criteria, label }: { accountId: string; criteria: CleanupCriteriaView; label: string }) {
  const { t } = useTranslation('mail');
  const queryClient = useQueryClient();
  const [plan, setPlan] = useState<CleanupPlanView | null>(null);

  const trash = useMutation<{ trashed: number }, Error, CleanupPlanView>({
    mutationFn: (confirmed) =>
      confirmMailCleanup(accountId, criteria, { messageCount: confirmed.messageCount, totalBytes: confirmed.totalBytes }),
    // Also on failure: some messages may have moved, so the old preview no longer holds.
    onSettled: () => {
      setPlan(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.mail.all });
    },
  });

  const preview = useMutation<CleanupPlanView, Error, void>({
    mutationFn: () => previewMailCleanup(accountId, criteria),
    onMutate: () => trash.reset(),
    onSuccess: (result) => setPlan(result),
  });

  return (
    <div className="section-gap-sm">
      {(plan === null || plan.messageCount === 0) && (
        <Button variant="secondary" busy={preview.isPending} onClick={() => preview.mutate()}>
          {label}
        </Button>
      )}
      {plan !== null && plan.messageCount === 0 && (
        <p role="status" className="muted small">
          {t('trash.none')}
        </p>
      )}
      {plan !== null && plan.messageCount > 0 && (
        <div role="group" aria-label={t('trash.confirmLabel')}>
          <p>{t('trash.summary', { count: plan.messageCount, megabytes: formatMegabytes(plan.totalBytes) })}</p>
          {plan.remainingCount > 0 && <p className="muted small">{t('trash.remaining', { count: plan.remainingCount })}</p>}
          <Button variant="danger" busy={trash.isPending} busyLabel={t('trash.moving')} onClick={() => trash.mutate(plan)}>
            {t('trash.confirm')}
          </Button>{' '}
          <Button variant="secondary" disabled={trash.isPending} onClick={() => setPlan(null)}>
            {t('trash.cancel')}
          </Button>
        </div>
      )}
      {trash.isSuccess && (
        <p role="status" className="muted small">
          {t('trash.done', { count: trash.data.trashed })}
        </p>
      )}
      <ErrorAlert error={preview.error ?? trash.error} />
    </div>
  );
}
