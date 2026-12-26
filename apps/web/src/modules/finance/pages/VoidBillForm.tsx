import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { Button, ErrorAlert } from '../../../ui';

export function VoidBillForm({ billId, onDone }: { billId: string; onDone: () => void }) {
  const { t } = useTranslation('utilities');
  const [reason, setReason] = useState('');
  const voidBill = useMutation({ mutationFn: () => api.post(`/finance/bills/${billId}/void`, { reason }), onSuccess: onDone });
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!voidBill.isPending) voidBill.mutate();
      }}
    >
      <h3 style={{ margin: 0 }}>{t('voidForm.title')}</h3>
      <p className="small muted" style={{ margin: 0 }}>
        {t('voidForm.note')}
      </p>
      <ErrorAlert error={voidBill.error} />
      <div className="field">
        <label htmlFor="void-reason">{t('voidForm.reason')}</label>
        <input id="void-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} required />
      </div>
      <div className="row">
        <Button type="submit" busy={voidBill.isPending} busyLabel={t('voidForm.submitting')}>
          {t('voidForm.submit')}
        </Button>
      </div>
    </form>
  );
}
