import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type BillSettlementDetail } from '../../../lib/api';
import { Alert, Button, ConfirmDialog, ErrorAlert, MoneyField } from '../../../ui';
import { civilDateOf, formatDate, formatMoney, signOf } from '../../../lib/format';
import { amountFieldText, amountRule, readField } from '../../../lib/amount';
import { queryKeys } from '../../../lib/query-keys';

type Kind = 'REDUCTION' | 'REOPENED';

/**
 * Money returned on a paid bill (decision C7-C). Until a person says what it
 * was, the bill stays paid and no new debt is shown.
 */
export function BillSettlement({ billId, locale, writable }: { billId: string; locale: string; writable: boolean }) {
  const { t } = useTranslation('utilities');
  const queryClient = useQueryClient();
  // null = untouched: the whole pending amount.
  const [typed, setTyped] = useState<string | null>(null);
  const [asking, setAsking] = useState<Kind | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const query = useQuery<BillSettlementDetail>({
    queryKey: queryKeys.billSettlement.one(billId),
    queryFn: () => api.get<BillSettlementDetail>(`/finance/bills/${billId}/settlement`),
  });

  const refresh = () => {
    setTyped(null);
    // 'bill-list' shows the settlement state on each row (UtilitiesPage), so it must be refreshed too.
    for (const queryKey of [
      queryKeys.billSettlement.all,
      queryKeys.contractAudit.all,
      queryKeys.billHistory.all,
      queryKeys.billList.all,
      queryKeys.calendar.all,
      queryKeys.inbox.all,
      queryKeys.inboxCounts.all,
      queryKeys.budget.all,
    ]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };
  const decide = useMutation({
    mutationFn: (v: { kind: Kind; amount: string }) => api.post(`/finance/bills/${billId}/adjustments`, v),
    onSuccess: refresh,
  });
  const revoke = useMutation({
    mutationFn: (v: { id: string; reason: string }) =>
      api.post(`/finance/bills/${billId}/adjustments/${v.id}/revoke`, { reason: v.reason }),
    onSuccess: refresh,
  });

  const s = query.data;
  if (!s) return <ErrorAlert error={query.error} />;
  const pending = signOf(s.pending) > 0;
  if (!pending && s.adjustments.length === 0) return null;
  const money = (v: string) => formatMoney(v, s.currency, locale);
  const kindLabel = (k: Kind) => (k === 'REDUCTION' ? t('settlement.kindReduction') : t('settlement.kindReopened'));
  const prefilled = amountFieldText(s.pending, s.currency);
  const amount = typed ?? prefilled;
  // These buttons are not a form submit: the field has to be checked here too.
  const reading = readField(amount, amountRule(s.currency), prefilled);

  return (
    <section className="card stack" aria-label={t('settlement.section')}>
      <ErrorAlert error={decide.error ?? revoke.error} />
      {pending && (
        <>
          <Alert tone="warning">
            <strong>{t('settlement.pendingTitle')}</strong> {t('settlement.pendingBody', { amount: money(s.pending) })}
          </Alert>
          {writable && (
            <>
              <MoneyField
                currency={s.currency}
                prefilled={prefilled}
                label={t('settlement.amountLabel', { currency: s.currency })}
                hint={t('settlement.amountHint')}
                value={amount}
                onChange={setTyped}
              />
              <div className="row">
                <Button variant="secondary" disabled={!reading.ok || decide.isPending} onClick={() => setAsking('REDUCTION')}>
                  {t('settlement.reduced')}
                </Button>
                <Button variant="secondary" disabled={!reading.ok || decide.isPending} onClick={() => setAsking('REOPENED')}>
                  {t('settlement.reopened')}
                </Button>
              </div>
            </>
          )}
        </>
      )}
      {s.adjustments.length > 0 && (
        <ul className="stack">
          {s.adjustments.map((a) => (
            <li key={a.id} className="spread">
              <span className="small">
                {formatDate(civilDateOf(a.createdAt), locale)} · {kindLabel(a.kind)} · {money(a.amount)}
                {a.revokedAt ? t('settlement.revokedSuffix', { reason: a.revokeReason }) : ''}
              </span>
              {!a.revokedAt && writable && (
                <Button
                  variant="secondary"
                  onClick={() => setRevoking(a.id)}
                  aria-label={t('settlement.revokeAria', { kind: kindLabel(a.kind), amount: money(a.amount) })}
                >
                  {t('settlement.revoke')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {asking && reading.ok && (
        <ConfirmDialog
          title={asking === 'REDUCTION' ? t('settlement.reducedTitle') : t('settlement.reopenedTitle')}
          confirmLabel={t('settlement.confirm')}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            decide.mutate({ kind: asking, amount: reading.value });
            setAsking(null);
          }}
        >
          <p>
            {asking === 'REDUCTION'
              ? t('settlement.reducedBody', { amount: money(reading.value) })
              : t('settlement.reopenedBody', { amount: money(reading.value) })}
          </p>
        </ConfirmDialog>
      )}
      {revoking && (
        <ConfirmDialog
          title={t('settlement.revokeTitle')}
          confirmLabel={t('settlement.revokeConfirm')}
          reasonLabel={t('settlement.reason')}
          onCancel={() => setRevoking(null)}
          onConfirm={(reason) => {
            revoke.mutate({ id: revoking, reason });
            setRevoking(null);
          }}
        >
          <p>{t('settlement.revokeBody')}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
