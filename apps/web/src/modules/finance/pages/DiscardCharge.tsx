import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { Button, ConfirmDialog, ErrorAlert } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/**
 * A charge that will not arrive (decision D17). It stops being expected or
 * missing; the reason and the history stay, and no money is recorded.
 */
export function DiscardCharge({ chargeId, label, onDone }: { chargeId: string; label: string; onDone?: () => void }) {
  const { t } = useTranslation('calendar');
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const discard = useMutation({
    mutationFn: (reason: string) => api.post(`/finance/recurring/charges/${chargeId}/dismiss`, { reason }),
    onSuccess: () => {
      for (const queryKey of [
        queryKeys.recurring.all,
        queryKeys.calendar.all,
        queryKeys.dashboard.all,
        queryKeys.budget.all,
        queryKeys.inbox.all,
        queryKeys.inboxCounts.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      onDone?.();
    },
  });
  return (
    <>
      <Button variant="secondary" busy={discard.isPending} onClick={() => setAsking(true)} aria-label={t('discard.ariaLabel', { label })}>
        {t('discard.button')}
      </Button>
      <ErrorAlert error={discard.error} />
      {asking && (
        <ConfirmDialog
          title={t('discard.title')}
          confirmLabel={t('discard.confirm')}
          reasonLabel={t('discard.reasonLabel')}
          onCancel={() => setAsking(false)}
          onConfirm={(reason) => {
            setAsking(false);
            discard.mutate(reason);
          }}
        >
          <p>{t('discard.body')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
