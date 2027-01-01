import { canWrite } from '../../../lib/permissions';
import { useState } from 'react';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ApiError, api, type Me, type Transaction } from '../../../lib/api';
import { SOURCE_LABELS, STATUS_LABELS, eventTitle, statusLabel, type CalendarEvent } from '../../../lib/calendar';
import { formatDate, formatMoney } from '../../../lib/format';
import { Button, ErrorAlert, SelectField, TextField } from '../../../ui';
import { DiscardCharge } from './DiscardCharge';
import { useCalendarRefresh } from './calendar-refresh';
import { queryKeys } from '../../../lib/query-keys';

export function EventDetail({
  me,
  event,
  holder,
  onClose,
  onEdit,
}: {
  me: Me;
  event: CalendarEvent;
  holder: string;
  onClose: () => void;
  onEdit: (id: string) => void;
}) {
  const { t } = useTranslation('calendar');
  const writable = canWrite(me);
  const locale = me.household.locale;
  const refresh = useCalendarRefresh();
  const [newDate, setNewDate] = useState(event.date);
  const occurrence = useMutation({
    mutationFn: (body: { status?: 'PAID' | 'CANCELLED' | null; movedTo?: string | null }) =>
      api.put(`/finance/calendar/events/${event.manual!.eventId}/occurrences/${event.manual!.nominalDate}`, body),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.del(`/finance/calendar/events/${event.manual!.eventId}`),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const endSeries = useMutation({
    mutationFn: () => api.post(`/finance/calendar/events/${event.manual!.eventId}/end-series`),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  // The server refuses a removal with a paid occurrence (409): then the series can be ended instead.
  const refusedBecausePaid = remove.error instanceof ApiError && remove.error.status === 409;
  const money = (v: string | null) => (v && event.currency ? formatMoney(v, event.currency, locale) : t('event.unknown'));

  return (
    <section className="card form-card" aria-label={t('event.detailLabel', { title: eventTitle(event) })}>
      <div className="spread">
        <h2>{eventTitle(event)}</h2>
        <Button variant="secondary" onClick={onClose}>
          {t('event.close')}
        </Button>
      </div>
      <p>
        <span className={`badge ${STATUS_LABELS[event.status]?.badge ?? ''}`}>{statusLabel(event)}</span> {formatDate(event.date, locale)} ·{' '}
        {SOURCE_LABELS[event.source]} · {holder}
      </p>
      {event.direction !== 'NONE' && (
        <p>
          {t('event.amount', { amount: money(event.amount) })}
          {event.outstanding && event.outstanding !== event.amount ? t('event.outstanding', { amount: money(event.outstanding) }) : ''}
        </p>
      )}
      {event.detail && <p className="small muted">{event.detail}</p>}
      <ErrorAlert error={occurrence.error} />
      {event.manual ? (
        <>
          {writable && (
            <div className="row">
              {event.status !== 'PAID' && (
                <Button onClick={() => occurrence.mutate({ status: 'PAID' })} busy={occurrence.isPending}>
                  {t('event.markDone')}
                </Button>
              )}
              {(event.status === 'PAID' || event.status === 'CANCELLED') && (
                <Button variant="secondary" disabled={occurrence.isPending} onClick={() => occurrence.mutate({ status: null })}>
                  {t('event.reopen')}
                </Button>
              )}
              {event.status !== 'CANCELLED' && (
                <Button variant="secondary" disabled={occurrence.isPending} onClick={() => occurrence.mutate({ status: 'CANCELLED' })}>
                  {t('event.cancelDate')}
                </Button>
              )}
              <Button variant="secondary" onClick={() => onEdit(event.manual!.eventId)}>
                {event.manual.recurring ? t('event.editSeries') : t('event.edit')}
              </Button>
            </div>
          )}
          {writable && (
            <div className="form-row">
              <TextField label={t('event.moveLabel')} type="date" value={newDate} onChange={setNewDate} />
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <Button
                  variant="secondary"
                  disabled={!newDate || newDate === event.date || occurrence.isPending}
                  onClick={() => occurrence.mutate({ movedTo: newDate })}
                >
                  {t('event.move')}
                </Button>
              </div>
            </div>
          )}
          {writable && (
            <div className="row">
              {!confirmingRemoval ? (
                <Button variant="secondary" onClick={() => setConfirmingRemoval(true)}>
                  {t('event.remove')}
                </Button>
              ) : (
                <>
                  <span>{t('event.removeConfirm', { title: eventTitle(event) })}</span>
                  <Button variant="secondary" onClick={() => remove.mutate()} busy={remove.isPending}>
                    {t('event.confirmRemove')}
                  </Button>
                  <Button variant="secondary" disabled={remove.isPending} onClick={() => setConfirmingRemoval(false)}>
                    {t('event.keep')}
                  </Button>
                </>
              )}
              {refusedBecausePaid && (
                <Button variant="secondary" onClick={() => endSeries.mutate()} busy={endSeries.isPending}>
                  {t('event.endSeries')}
                </Button>
              )}
            </div>
          )}
          {writable && <ErrorAlert error={remove.error ?? endSeries.error} />}
          <p className="small muted">{t('event.noExpense')}</p>
        </>
      ) : (
        <>
          {event.expectedChargeId && (
            <>
              {writable && (
                <>
                  <MatchCharge me={me} event={event} onDone={onClose} />
                  <p className="small muted">{t('event.discardHint')}</p>
                  <DiscardCharge
                    chargeId={event.expectedChargeId}
                    label={t('event.chargeLabel', { name: eventTitle(event), date: formatDate(event.date, locale) })}
                    onDone={onClose}
                  />
                </>
              )}
            </>
          )}
          <Link to={event.link}>{t('event.goToSource')}</Link>
        </>
      )}
    </section>
  );
}

/** Says which recorded movement paid an expected charge. It creates nothing. */
export function MatchCharge({ me, event, onDone }: { me: Me; event: CalendarEvent; onDone: () => void }) {
  const { t } = useTranslation('calendar');
  const locale = me.household.locale;
  const refresh = useCalendarRefresh();
  const [transactionId, setTransaction] = useState('');
  // Os movimentos mais antigos também podem ser o pagamento: pagina-se em vez de ficar nos 200 mais recentes.
  const recent = useInfiniteQuery({
    queryKey: queryKeys.transactions.matchOptions(),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<{ items: Transaction[]; nextCursor: string | null }>(
        pageParam ? `/finance/transactions?limit=200&cursor=${encodeURIComponent(pageParam)}` : '/finance/transactions?limit=200',
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const match = useMutation({
    mutationFn: () => api.post(`/finance/recurring/charges/${event.expectedChargeId}/match`, { transactionId }),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
  // With a category the rule has a direction, and the server refuses the other kind; without one it accepts either.
  const kinds = !event.categoryId ? ['EXPENSE', 'INCOME'] : [event.direction === 'IN' ? 'INCOME' : 'EXPENSE'];
  const options = (recent.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (tx) => tx.currency === event.currency && kinds.includes(tx.kind) && !tx.reversalOfId,
  );
  return (
    <div className="form-row">
      <SelectField label={t('match.label')} value={transactionId} onChange={setTransaction}>
        <option value="">{t('match.choose')}</option>
        {options.map((tx) => (
          <option key={tx.id} value={tx.id}>
            {formatDate(tx.date, locale)} · {tx.description} · {formatMoney(tx.amount, tx.currency, locale)}
          </option>
        ))}
      </SelectField>
      <div className="field" style={{ justifyContent: 'flex-end' }}>
        <Button variant="secondary" disabled={!transactionId} busy={match.isPending} onClick={() => match.mutate()}>
          {t('match.link')}
        </Button>
      </div>
      <ErrorAlert error={match.error} />
      {recent.hasNextPage && (
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" busy={recent.isFetchingNextPage} onClick={() => void recent.fetchNextPage()}>
            {t('match.more')}
          </Button>
        </div>
      )}
      <ErrorAlert error={recent.error} />
    </div>
  );
}
