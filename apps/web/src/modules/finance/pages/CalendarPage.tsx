import { canWrite } from '../../../lib/permissions';
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ApiError, api, type Account, type Category, type Me, type Transaction } from '../../../lib/api';
import type { ContractItem } from '../../../lib/contracts';
import {
  SOURCE_LABELS,
  STATUS_LABELS,
  addIsoDays,
  monthGrid,
  monthRange,
  shiftMonth,
  statusLabel,
  type CalendarEvent,
  type CalendarResponse,
} from '../../../lib/calendar';
import { newIdempotencyKey } from '../../../lib/benefits';
import { formatDate, formatMonth, formatMoney, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, readField, toApiDecimal } from '../../../lib/amount';
import { PersonSelect, personName, usePeople } from '../../../lib/people';
import {
  ConfirmDialog,
  Button,
  DataTable,
  ErrorAlert,
  FormCard,
  Loading,
  MoneyField,
  SelectField,
  StatCard,
  TextField,
  useIsDirty,
} from '../../../ui';
import { DiscardCharge } from './DiscardCharge';
import { FiscalObligationsPanel } from './FiscalObligationsPanel';

/**
 * Calendário financeiro. A API calcula os eventos, os estados e os totais a
 * partir das origens; este ecrã apresenta-os e só edita eventos manuais.
 */
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const UPCOMING_DAYS = 60;
/** As far back as one request allows (400 days): nothing overdue drops out after two months. */
const OVERDUE_DAYS = 400 - UPCOMING_DAYS;

export function CalendarPage({ me }: { me: Me }) {
  const { t } = useTranslation('calendar');
  const locale = me.household.locale;
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [filters, setFilters] = useState({ personId: '', accountId: '', source: '', status: '', currency: '' });
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  /** An event id, or 'new'. */
  const [editing, setEditing] = useState<string | null>(null);
  const people = usePeople();
  const accounts = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/finance/accounts') });

  // A half-written currency code is kept in the field and not asked for: the API refuses it (FIN-053).
  const applied = { ...filters, currency: filters.currency.length === 3 ? filters.currency : '' };
  const query = (from: string, to: string) => {
    const params = new URLSearchParams({ from, to });
    for (const [key, value] of Object.entries(applied)) if (value) params.set(key, value);
    return `/finance/calendar?${params.toString()}`;
  };
  const range = monthRange(month);
  const monthView = useQuery<CalendarResponse>({
    queryKey: ['calendar', range.from, applied],
    queryFn: () => api.get<CalendarResponse>(query(range.from, range.to)),
  });
  // The list starts at the household's today, which the API returns.
  const today = monthView.data?.today ?? todayIso();
  const upcoming = useQuery<CalendarResponse>({
    queryKey: ['calendar', 'upcoming', today, applied],
    queryFn: () => api.get<CalendarResponse>(query(addIsoDays(today, -OVERDUE_DAYS), addIsoDays(today, UPCOMING_DAYS))),
  });

  const money = (value: string, currency: string) => formatMoney(value, currency, locale);
  const set = (key: keyof typeof filters) => (value: string) => {
    setSelected(null);
    setFilters({ ...filters, [key]: value });
  };
  const monthName = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${range.from}T00:00:00Z`),
  );
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of monthView.data?.events ?? []) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  const pending = (upcoming.data?.events ?? []).filter(
    (e) =>
      !['PAID', 'CANCELLED', 'INFO'].includes(e.status) && (e.date >= today || e.status === 'OVERDUE' || e.status === 'PARTIALLY_PAID'),
  );

  const openEvent = (e: CalendarEvent) => {
    setEditing(null);
    setSelected(e);
  };

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {canWrite(me) && (
          <Button
            onClick={() => {
              setSelected(null);
              setEditing(editing === 'new' ? null : 'new');
            }}
            aria-expanded={editing === 'new'}
          >
            {t('newEvent')}
          </Button>
        )}
      </div>
      <p className="muted small">{t('intro', { timezone: monthView.data?.timezone ?? me.household.timezone })}</p>

      {editing && (
        <EventForm
          key={editing}
          me={me}
          eventId={editing === 'new' ? null : editing}
          onDone={() => {
            setEditing(null);
            setSelected(null);
          }}
        />
      )}

      <div className="card form-row" role="group" aria-label={t('filters.label')}>
        <PersonSelect label={t('filters.person')} value={filters.personId} onChange={set('personId')} emptyLabel={t('filters.allPeople')} />
        <SelectField label={t('filters.account')} value={filters.accountId} onChange={set('accountId')}>
          <option value="">{t('filters.allAccounts')}</option>
          {(accounts.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('filters.type')} value={filters.source} onChange={set('source')}>
          <option value="">{t('filters.all')}</option>
          {Object.entries(SOURCE_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('filters.status')} value={filters.status} onChange={set('status')}>
          <option value="">{t('filters.all')}</option>
          {Object.entries(STATUS_LABELS).map(([value, s]) => (
            <option key={value} value={value}>
              {s.label}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('filters.currency')}
          value={filters.currency}
          onChange={(v) => (v.length === 0 || v.length === 3 ? set('currency')(v.toUpperCase()) : setFilters({ ...filters, currency: v }))}
          maxLength={3}
          placeholder={t('filters.allCurrencies')}
        />
      </div>

      <FiscalObligationsPanel />
      <ProjectionSection locale={locale} month={month} personId={filters.personId} accountId={filters.accountId} />

      {selected && (
        <EventDetail
          // Another event is another panel: a removal being confirmed, a date or a chosen payment must not pass to it.
          key={selected.id}
          me={me}
          event={selected}
          holder={personName(people.data, selected.personId, t('event.household'))}
          onClose={() => setSelected(null)}
          onEdit={(id) => {
            setSelected(null);
            setEditing(id);
          }}
        />
      )}

      <section aria-labelledby="month-title">
        <div className="spread calendar__bar">
          <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t('month.previous')}>
            ‹
          </Button>
          <h2 id="month-title" aria-live="polite">
            {monthName}
          </h2>
          <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t('month.next')}>
            ›
          </Button>
        </div>
        <ErrorAlert error={monthView.error} />
        {!monthView.data ? (
          !monthView.isError && <Loading />
        ) : (
          <>
            {monthView.data.totalsByCurrency.length > 0 && (
              <div className="grid grid--stats">
                {monthView.data.totalsByCurrency.map((total) => (
                  <StatCard
                    key={total.currency}
                    label={t('totals.label', { currency: total.currency })}
                    value={money(total.toPay, total.currency)}
                    hint={total.withoutAmount > 0 ? t('totals.hintWithout', { count: total.withoutAmount }) : t('totals.hint')}
                  />
                ))}
              </div>
            )}
            <div className="card calendar">
              <table className="calendar__grid">
                <caption className="visually-hidden">{t('month.caption', { month: monthName })}</caption>
                <thead>
                  <tr>
                    {WEEKDAY_KEYS.map((d) => (
                      <th key={d} scope="col">
                        {t(`weekdays.${d}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthGrid(month).map((week, i) => (
                    <tr key={i}>
                      {week.map((date, j) => (
                        <td
                          key={date ?? `pad-${i}-${j}`}
                          className={date === today ? 'calendar__today' : undefined}
                          data-empty={!date || !byDay.has(date) ? '' : undefined}
                        >
                          {date && (
                            <>
                              <div className="calendar__day">
                                {/* eslint-disable-next-line no-restricted-syntax -- dia do mês, não é montante */}
                                <time dateTime={date}>{Number(date.slice(8))}</time>
                                {date === today && <span className="visually-hidden"> {t('month.today')}</span>}
                              </div>
                              <ul>
                                {(byDay.get(date) ?? []).map((e) => (
                                  <li key={e.id}>
                                    <button
                                      type="button"
                                      className={`calendar__event calendar__event--${e.status.toLowerCase()}`}
                                      onClick={() => openEvent(e)}
                                      aria-label={t('event.aria', {
                                        title: e.title,
                                        date: formatDate(e.date, locale),
                                        status: statusLabel(e),
                                      })}
                                    >
                                      {e.title}
                                      <span className="calendar__event-status">{statusLabel(e)}</span>
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="card" aria-labelledby="upcoming-title" style={{ marginTop: 'var(--space-4)' }}>
        <h2 id="upcoming-title">{t('upcoming.title', { overdue: OVERDUE_DAYS, upcoming: UPCOMING_DAYS })}</h2>
        <ErrorAlert error={upcoming.error} />
        {!upcoming.data ? (
          !upcoming.isError && <Loading />
        ) : pending.length === 0 ? (
          <p className="empty small">{t('upcoming.empty')}</p>
        ) : (
          <DataTable
            caption={t('upcoming.caption')}
            rows={pending}
            rowKey={(e) => e.id}
            columns={[
              {
                header: t('upcoming.commitment'),
                cell: (e) => (
                  <>
                    <button type="button" className="link-button" onClick={() => openEvent(e)}>
                      {e.title}
                    </button>
                    <div className="small muted">
                      {formatDate(e.date, locale)} · {SOURCE_LABELS[e.source]}
                      {e.countsInTotal || e.direction !== 'OUT'
                        ? ''
                        : e.paidWithBenefit
                          ? ` · ${t('upcoming.benefitCard')}`
                          : ` · ${t('upcoming.countedElsewhere')}`}
                    </div>
                  </>
                ),
              },
              {
                header: t('upcoming.status'),
                cell: (e) => <span className={`badge ${STATUS_LABELS[e.status]?.badge ?? ''}`}>{statusLabel(e)}</span>,
              },
              {
                header: t('upcoming.amount'),
                numeric: true,
                cell: (e) =>
                  e.outstanding && e.currency
                    ? `${e.direction === 'IN' ? '+' : ''}${money(e.outstanding, e.currency)}`
                    : t('upcoming.unknown'),
              },
            ]}
          />
        )}
      </section>
    </>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: ['calendar'] });
}

function EventDetail({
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
  const refresh = useRefresh();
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
    <section className="card form-card" aria-label={t('event.detailLabel', { title: event.title })}>
      <div className="spread">
        <h2>{event.title}</h2>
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
                  <span>{t('event.removeConfirm', { title: event.title })}</span>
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
                    label={t('event.chargeLabel', { name: event.title, date: formatDate(event.date, locale) })}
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
  const refresh = useRefresh();
  const [transactionId, setTransaction] = useState('');
  // Os movimentos mais antigos também podem ser o pagamento: pagina-se em vez de ficar nos 200 mais recentes.
  const recent = useInfiniteQuery({
    queryKey: ['transactions', 'match-options'],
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
  const options = (recent.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (tx) => tx.currency === event.currency && (tx.kind === 'EXPENSE' || tx.kind === 'INCOME') && !tx.reversalOfId,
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

interface ManualEvent {
  title: string;
  kind: string;
  description: string | null;
  startDate: string;
  frequency: string | null;
  endDate: string | null;
  amount: string | null;
  currency: string | null;
  amountIsEstimate: boolean;
  personId: string | null;
  isCancelled: boolean;
}

export function EventForm({ me, eventId, onDone }: { me: Me; eventId: string | null; onDone: () => void }) {
  const existing = useQuery<ManualEvent>({
    queryKey: ['calendar-event', eventId],
    queryFn: () => api.get<ManualEvent>(`/finance/calendar/events/${eventId}`),
    enabled: eventId !== null,
    staleTime: 0,
  });
  if (eventId && !existing.data) return existing.isError ? <ErrorAlert error={existing.error} /> : <Loading />;
  return <EventFields me={me} eventId={eventId} event={existing.data ?? null} onDone={onDone} />;
}

function EventFields({ me, eventId, event, onDone }: { me: Me; eventId: string | null; event: ManualEvent | null; onDone: () => void }) {
  const { t } = useTranslation('calendar');
  const refresh = useRefresh();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [storedAmount] = useState(() => (event ? amountFieldText(event.amount, event.currency ?? me.household.baseCurrency) : ''));
  const [f, setF] = useState({
    title: event?.title ?? '',
    kind: event?.kind ?? 'OTHER',
    description: event?.description ?? '',
    startDate: event?.startDate ?? '',
    frequency: event?.frequency ?? '',
    endDate: event?.endDate ?? '',
    amount: storedAmount,
    currency: event?.currency ?? me.preferences?.currency ?? me.household.baseCurrency,
    amountIsEstimate: event?.amountIsEstimate ?? true,
    personId: event?.personId ?? '',
  });
  const set = (key: keyof typeof f) => (value: string) => setF({ ...f, [key]: value });
  const amountReadable = !f.amount || readField(f.amount, amountRule(f.currency), storedAmount).ok;

  const save = useMutation({
    mutationFn: (cancelSeries: boolean) => {
      const empty = eventId ? null : undefined;
      const body = {
        title: f.title,
        kind: f.kind,
        description: f.description || empty,
        startDate: f.startDate,
        frequency: f.frequency || empty,
        endDate: f.endDate || empty,
        amount: f.amount ? toApiDecimal(f.amount, amountRule(f.currency), storedAmount) : empty,
        currency: f.amount ? f.currency.toUpperCase() : empty,
        amountIsEstimate: f.amountIsEstimate,
        personId: f.personId || empty,
      };
      return eventId
        ? api.patch(`/finance/calendar/events/${eventId}`, { ...body, ...(cancelSeries ? { isCancelled: true } : {}) })
        : api.post('/finance/calendar/events', { ...body, idempotencyKey });
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const [endingSeries, setEndingSeries] = useState(false);
  const dirty = useIsDirty([JSON.stringify(f)]);
  return (
    <>
      <FormCard
        dirty={dirty}
        title={eventId ? t('form.editTitle') : t('form.newTitle')}
        hint={t('form.hint')}
        pending={save.isPending}
        error={save.error}
        focusOnMount
        onSubmit={() => save.mutate(false)}
        onCancel={onDone}
      >
        <div className="form-row">
          <TextField label={t('form.title')} value={f.title} onChange={set('title')} required maxLength={140} />
          <SelectField label={t('form.category')} value={f.kind} onChange={set('kind')}>
            <option value="TAX">{t('form.kindTax')}</option>
            <option value="INSURANCE">{t('form.kindInsurance')}</option>
            <option value="OTHER">{t('form.kindOther')}</option>
          </SelectField>
          <TextField label={t('form.startDate')} type="date" value={f.startDate} onChange={set('startDate')} required />
          <SelectField label={t('form.repeat')} value={f.frequency} onChange={set('frequency')}>
            <option value="">{t('form.onceOnly')}</option>
            <option value="WEEKLY">{t('form.weekly')}</option>
            <option value="MONTHLY">{t('form.monthly')}</option>
            <option value="QUARTERLY">{t('form.quarterly')}</option>
            <option value="SEMIANNUAL">{t('form.semiannual')}</option>
            <option value="ANNUAL">{t('form.annual')}</option>
          </SelectField>
          {f.frequency && <TextField label={t('form.until')} type="date" value={f.endDate} onChange={set('endDate')} />}
        </div>
        <div className="form-row">
          <MoneyField
            label={t('form.amount')}
            currency={f.currency}
            prefilled={storedAmount}
            value={f.amount}
            onChange={set('amount')}
            placeholder={t('form.unknownAmount')}
          />
          <TextField label={t('form.currency')} value={f.currency} onChange={set('currency')} maxLength={3} pattern="[A-Za-z]{3}" />
          <SelectField
            label={t('form.amountIs')}
            value={f.amountIsEstimate ? '1' : '0'}
            onChange={(v) => setF({ ...f, amountIsEstimate: v === '1' })}
          >
            <option value="1">{t('form.estimate')}</option>
            <option value="0">{t('form.confirmed')}</option>
          </SelectField>
          <PersonSelect label={t('form.who')} value={f.personId} onChange={set('personId')} emptyLabel={t('form.householdShared')} />
        </div>
        <TextField label={t('form.notes')} value={f.description} onChange={set('description')} maxLength={1000} />
        {eventId && (
          <p>
            {/* Not a form submit: the amount has to be checked here too. */}
            <Button variant="secondary" disabled={!amountReadable || save.isPending} onClick={() => setEndingSeries(true)}>
              {t('form.endSeries')}
            </Button>{' '}
            <span className="small muted">{t('form.endSeriesNote')}</span>
          </p>
        )}
      </FormCard>
      {/* Outside the form: a dialog's own <form> must not be nested in it. */}
      {endingSeries && (
        <ConfirmDialog
          title={t('confirmEndSeries.title')}
          confirmLabel={t('confirmEndSeries.confirm')}
          onCancel={() => setEndingSeries(false)}
          onConfirm={() => {
            setEndingSeries(false);
            save.mutate(true);
          }}
        >
          <p>{t('form.endSeriesNote')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

interface ProjectionRowView {
  month: string;
  currency: string;
  personId: string | null;
  accountId: string | null;
  categoryId: string | null;
  contractId: string | null;
  planned: string;
  committed: string;
  realized: string;
  withoutAmount: number;
  forecastCount: number;
}

/**
 * Commitments of the next twelve months (issue #2), read from the server's projection.
 * Each currency is its own row group; amounts are never added across currencies.
 */
function ProjectionSection({ locale, month, personId, accountId }: { locale: string; month: string; personId: string; accountId: string }) {
  const { t } = useTranslation('calendar');
  const people = usePeople();
  const accounts = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/finance/accounts') });
  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/finance/categories/flat') });
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/finance/contracts') });
  const from = monthRange(month).from;
  const to = monthRange(shiftMonth(month, 11)).to;
  const params = new URLSearchParams({ from, to });
  if (personId) params.set('personId', personId);
  if (accountId) params.set('accountId', accountId);
  const projection = useQuery<{ rows: ProjectionRowView[] }>({
    queryKey: ['calendar', 'projection', from, to, personId, accountId],
    queryFn: () => api.get<{ rows: ProjectionRowView[] }>(`/finance/calendar/projection?${params.toString()}`),
  });
  const name = (list: { id: string; name: string }[] | undefined, id: string | null) =>
    id === null ? '—' : (list?.find((x) => x.id === id)?.name ?? '…');

  return (
    <section className="card" aria-label={t('projection.title')}>
      <h2 style={{ marginTop: 0 }}>{t('projection.title')}</h2>
      <p className="small muted">{t('projection.hint')}</p>
      {projection.isLoading && <p className="empty small">{t('projection.loading')}</p>}
      {projection.isError && <ErrorAlert error={projection.error} />}
      {projection.data?.rows?.length === 0 && <p className="empty small">{t('projection.empty')}</p>}
      {projection.data?.rows && projection.data.rows.length > 0 && (
        <table>
          <caption className="visually-hidden">{t('projection.title')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('projection.month')}</th>
              <th scope="col">{t('projection.currency')}</th>
              <th scope="col">{t('projection.person')}</th>
              <th scope="col">{t('projection.account')}</th>
              <th scope="col">{t('projection.category')}</th>
              <th scope="col">{t('projection.contract')}</th>
              <th scope="col">{t('projection.planned')}</th>
              <th scope="col">{t('projection.committed')}</th>
              <th scope="col">{t('projection.realized')}</th>
            </tr>
          </thead>
          <tbody>
            {projection.data.rows.map((r, i) => (
              <tr key={`${r.month}-${r.currency}-${i}`}>
                <td>{formatMonth(r.month, locale)}</td>
                <td>{r.currency}</td>
                <td>{r.personId === null ? t('projection.household') : personName(people.data, r.personId)}</td>
                <td>{name(accounts.data, r.accountId)}</td>
                <td>{name(categories.data, r.categoryId)}</td>
                <td>{name(contracts.data, r.contractId)}</td>
                <td>{formatMoney(r.planned, r.currency, locale)}</td>
                <td>
                  {formatMoney(r.committed, r.currency, locale)}
                  {r.withoutAmount > 0 && (
                    <span className="small muted"> · {t('projection.withoutAmount', { count: r.withoutAmount })}</span>
                  )}
                </td>
                <td>{formatMoney(r.realized, r.currency, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
