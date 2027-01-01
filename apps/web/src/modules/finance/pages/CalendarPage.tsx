import { canWrite } from '../../../lib/permissions';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Me } from '../../../lib/api';
import {
  SOURCE_LABELS,
  eventTitle,
  STATUS_LABELS,
  addIsoDays,
  monthGrid,
  monthRange,
  shiftMonth,
  statusLabel,
  type CalendarEvent,
  type CalendarResponse,
} from '../../../lib/calendar';
import { formatDate, formatMoney, todayIso } from '../../../lib/format';
import { PersonSelect, personName, usePeople } from '../../../lib/people';
import { Button, DataTable, ErrorAlert, Loading, SelectField, StatCard, TextField } from '../../../ui';
import { FiscalObligationsPanel } from './FiscalObligationsPanel';
import { EventDetail } from './CalendarEventDetail';
import { EventForm } from './CalendarEventForm';
import { ProjectionSection } from './CalendarProjection';
import { queryKeys } from '../../../lib/query-keys';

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
  const accounts = useQuery<Account[]>({ queryKey: queryKeys.accounts.all, queryFn: () => api.get<Account[]>('/finance/accounts') });

  // A half-written currency code is kept in the field and not asked for: the API refuses it (FIN-053).
  const applied = { ...filters, currency: filters.currency.length === 3 ? filters.currency : '' };
  const query = (from: string, to: string) => {
    const params = new URLSearchParams({ from, to });
    for (const [key, value] of Object.entries(applied)) if (value) params.set(key, value);
    return `/finance/calendar?${params.toString()}`;
  };
  const range = monthRange(month);
  const monthView = useQuery<CalendarResponse>({
    queryKey: queryKeys.calendar.list(range.from, applied),
    queryFn: () => api.get<CalendarResponse>(query(range.from, range.to)),
  });
  // The list starts at the household's today, which the API returns.
  const today = monthView.data?.today ?? todayIso();
  const upcoming = useQuery<CalendarResponse>({
    queryKey: queryKeys.calendar.upcoming(today, applied),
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
                                        title: eventTitle(e),
                                        date: formatDate(e.date, locale),
                                        status: statusLabel(e),
                                      })}
                                    >
                                      {eventTitle(e)}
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
                      {eventTitle(e)}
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
