import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import { type BenefitCard, type BenefitMovement, type BenefitMovementPage } from '../../../lib/benefits';
import { KIND_LABELS, formatDate, formatMoney, isNegative, signOf } from '../../../lib/format';
import { BenefitImport } from './BenefitImport';
import { Button, ConfirmDialog, ErrorAlert } from '../../../ui';
import { useBenefitRefresh } from './benefit-refresh';
import { CardForm } from './BenefitCardForm';
import { PurchaseForm, ReversalForm, TopUpForm } from './BenefitMovementForms';
import { TopUpSources } from './BenefitTopUpSources';
import type { Action } from './benefit-action';
import { queryKeys } from '../../../lib/query-keys';

export function CardDetail({
  me,
  card,
  action,
  setAction,
  writable,
}: {
  me: Me;
  card: BenefitCard;
  action: Action;
  setAction: (a: Action) => void;
  writable: boolean;
}) {
  const { t } = useTranslation('benefits');
  const locale = me.household.locale;
  const refresh = useBenefitRefresh();
  const active = card.status === 'ACTIVE';
  const history = useInfiniteQuery({
    queryKey: queryKeys.benefitMovements.ofCard(card.id),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<BenefitMovementPage>(`/finance/benefit-cards/${card.id}/movements?limit=${MOVEMENTS_PAGE}${cursorQuery(pageParam)}`),
    getNextPageParam: (last) => last.nextCursor,
  });
  const movements = history.data?.pages.flatMap((p) => p.movements) ?? [];
  // The import needs every purchase that can still be reversed, not just the first page.
  const reversible = useQuery<{ movements: BenefitMovement[] }>({
    queryKey: queryKeys.benefitReversible.ofCard(card.id),
    enabled: action?.type === 'import',
    queryFn: async () => {
      const all: BenefitMovement[] = [];
      let cursor: string | null = null;
      do {
        const page: BenefitMovementPage = await api.get<BenefitMovementPage>(
          `/finance/benefit-cards/${card.id}/movements?reversibleOnly=true&limit=${MOVEMENTS_PAGE}${cursorQuery(cursor)}`,
        );
        all.push(...page.movements);
        cursor = page.nextCursor;
      } while (cursor);
      return { movements: all };
    },
  });
  const toggle = useMutation({
    mutationFn: () => api.post(`/finance/benefit-cards/${card.id}/${active ? 'archive' : 'reactivate'}`),
    onSuccess: refresh,
  });
  const cancel = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.del(`/finance/transactions/${v.id}`, { reason: v.reason }),
    onSuccess: refresh,
  });
  const [confirming, setConfirming] = useState<{ type: 'toggle' } | { type: 'cancel'; movement: BenefitMovement } | null>(null);
  const close = () => setAction(null);

  return (
    <section className="card" aria-label={t('detail.aria', { name: card.name })}>
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>{card.name}</h2>
        {writable && (
          <div className="row">
            {active && (
              <>
                <Button onClick={() => setAction({ type: 'purchase' })}>{t('detail.purchase')}</Button>
                <Button variant="secondary" onClick={() => setAction({ type: 'topUp' })}>
                  {t('detail.topUp')}
                </Button>
                <Button variant="secondary" onClick={() => setAction({ type: 'import' })}>
                  {t('detail.import')}
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setAction({ type: 'edit' })}>
              {t('detail.edit')}
            </Button>
            <Button variant="secondary" disabled={toggle.isPending} onClick={() => setConfirming({ type: 'toggle' })}>
              {active ? t('detail.archive') : t('detail.reactivate')}
            </Button>
          </div>
        )}
      </div>
      <ErrorAlert error={toggle.error ?? cancel.error} />
      {confirming?.type === 'toggle' && (
        <ConfirmDialog
          title={active ? t('detail.archiveTitle', { name: card.name }) : t('detail.reactivateTitle', { name: card.name })}
          confirmLabel={active ? t('detail.archive') : t('detail.reactivate')}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            toggle.mutate();
          }}
        >
          <p>{active ? t('detail.archiveBody') : t('detail.reactivateBody')}</p>
        </ConfirmDialog>
      )}
      {confirming?.type === 'cancel' && (
        <ConfirmDialog
          title={t('detail.cancelTitle')}
          confirmLabel={t('detail.cancelConfirm')}
          danger
          reasonLabel={t('detail.reason')}
          onCancel={() => setConfirming(null)}
          onConfirm={(reason) => {
            const id = confirming.movement.transactionId;
            setConfirming(null);
            cancel.mutate({ id, reason });
          }}
        >
          <p>{t('detail.cancelBody', { description: confirming.movement.description })}</p>
        </ConfirmDialog>
      )}

      <div style={{ marginTop: 'var(--space-3)' }}>
        {writable && action?.type === 'edit' && <CardForm me={me} card={card} onDone={close} />}
        {writable && action?.type === 'topUp' && <TopUpForm card={card} onDone={close} />}
        {writable && action?.type === 'import' && reversible.isError && <ErrorAlert error={reversible.error} />}
        {writable && action?.type === 'import' && reversible.isSuccess && (
          <BenefitImport me={me} card={card} movements={reversible.data.movements} onClose={close} />
        )}
        {writable && action?.type === 'purchase' && <PurchaseForm card={card} locale={locale} onDone={close} />}
        {writable && action?.type === 'reverse' && (
          <ReversalForm key={action.movement.transactionId} card={card} purchase={action.movement} onDone={close} />
        )}
      </div>

      {active && <TopUpSources card={card} locale={locale} writable={writable} />}

      {history.isLoading ? (
        <p className="empty small">{t('detail.loading')}</p>
      ) : history.isError ? (
        <ErrorAlert error={history.error} />
      ) : movements.length === 0 ? (
        <p className="empty small">{t('detail.noMovements', { balance: formatMoney(card.openingBalance, card.currency, locale) })}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('detail.movement')}</th>
                <th className="num">{t('detail.amountBalance')}</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => {
                const cancelled = m.status === 'CANCELLED';
                const reversible = !cancelled && signOf(m.reversibleAmount) !== 0;
                return (
                  <tr key={m.transactionId} className={cancelled ? 'row--archived' : undefined}>
                    <td>
                      {m.description}{' '}
                      <span className="badge badge--neutral">
                        {m.reversalOfId ? t('detail.reversal') : (KIND_LABELS[m.kind] ?? m.kind)}
                      </span>{' '}
                      {cancelled && <span className="badge badge--warning">{t('detail.cancelled')}</span>}
                      <div className="small muted">
                        {formatDate(m.date, locale)}
                        {m.kind === 'EXPENSE' && m.category ? ` · ${m.category}` : null}
                        {m.otherPayments.map(
                          (o) =>
                            ` · ${t('detail.otherPayment', { amount: formatMoney(o.amount, card.currency, locale), account: o.accountName })}`,
                        )}
                      </div>
                      {!cancelled && active && writable && (
                        <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                          {reversible && (
                            <Button variant="secondary" onClick={() => setAction({ type: 'reverse', movement: m })}>
                              {t('detail.reverse')}
                            </Button>
                          )}
                          <Button
                            variant="secondary"
                            disabled={cancel.isPending}
                            onClick={() => setConfirming({ type: 'cancel', movement: m })}
                          >
                            {t('detail.cancel')}
                          </Button>
                        </div>
                      )}
                    </td>
                    <td className={`num ${isNegative(m.amount) ? 'negative' : 'positive'}`}>
                      {formatMoney(m.amount, card.currency, locale)}
                      {m.balanceAfter && (
                        <div className="small muted">
                          {t('detail.balanceAfter', { balance: formatMoney(m.balanceAfter, card.currency, locale) })}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {history.hasNextPage && (
            <div className="row" style={{ justifyContent: 'center', padding: 'var(--space-3)' }}>
              <Button variant="secondary" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
                {t('detail.showMore')}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const MOVEMENTS_PAGE = 50;

/** The cursor part of a movements URL, when there is one. */
const cursorQuery = (cursor: string | null | undefined) => (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
