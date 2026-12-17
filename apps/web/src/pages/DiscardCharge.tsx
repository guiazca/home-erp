import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Button, ConfirmDialog, ErrorAlert } from '../ui';
import { useCanWrite } from '../lib/permissions';

/**
 * A charge that will not arrive (decision D17). It stops being expected or
 * missing; the reason and the history stay, and no money is recorded.
 */
export function DiscardCharge({ chargeId, label, onDone }: { chargeId: string; label: string; onDone?: () => void }) {
  const queryClient = useQueryClient();
  const writable = useCanWrite();
  const [asking, setAsking] = useState(false);
  const discard = useMutation({
    mutationFn: (reason: string) => api.post(`/recurring/charges/${chargeId}/dismiss`, { reason }),
    onSuccess: () => {
      for (const key of ['recurring', 'calendar', 'dashboard', 'budget-status', 'inbox', 'inbox-counts']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      onDone?.();
    },
  });
  return (
    <>
      {writable && (
        <Button variant="secondary" busy={discard.isPending} onClick={() => setAsking(true)} aria-label={`Descartar a cobrança ${label}`}>
          Descartar
        </Button>
      )}
      <ErrorAlert error={discard.error} />
      {asking && (
        <ConfirmDialog
          title="Descartar esta cobrança?"
          confirmLabel="Descartar cobrança"
          reasonLabel="Motivo (pelo menos 3 caracteres)"
          onCancel={() => setAsking(false)}
          onConfirm={(reason) => {
            setAsking(false);
            discard.mutate(reason);
          }}
        >
          <p>
            Deixa de ser esperada ou de aparecer em falta. O motivo fica no histórico e nenhum movimento é registado. Não se
            pode desfazer.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
