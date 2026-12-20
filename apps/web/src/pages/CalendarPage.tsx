import { canWrite } from '../lib/permissions';
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ApiError, api, type Me, type Transaction } from '../lib/api';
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
} from '../lib/calendar';
import { newIdempotencyKey } from '../lib/benefits';
import { formatDate, formatMoney, todayIso } from '../lib/format';
import { amountFieldText, amountRule, readField, toApiDecimal } from '../lib/amount';
import { PersonSelect, personName, usePeople } from '../lib/people';
import { Button, DataTable, ErrorAlert, FormCard, Loading, MoneyField, SelectField, StatCard, TextField, useIsDirty } from '../ui';
import { DiscardCharge } from './DiscardCharge';

/**
 * Calendário financeiro. A API calcula os eventos, os estados e os totais a
 * partir das origens; este ecrã apresenta-os e só edita eventos manuais.
 */
const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const UPCOMING_DAYS = 60;
/** As far back as one request allows (400 days): nothing overdue drops out after two months. */
const OVERDUE_DAYS = 400 - UPCOMING_DAYS;

export function CalendarPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [filters, setFilters] = useState({ personId: '', source: '', status: '', currency: '' });
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  /** An event id, or 'new'. */
  const [editing, setEditing] = useState<string | null>(null);
  const people = usePeople();

  const query = (from: string, to: string) => {
    const params = new URLSearchParams({ from, to });
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    return `/calendar?${params.toString()}`;
  };
  const range = monthRange(month);
  const monthView = useQuery<CalendarResponse>({
    queryKey: ['calendar', range.from, filters],
    queryFn: () => api.get<CalendarResponse>(query(range.from, range.to)),
  });
  // The list starts at the household's today, which the API returns.
  const today = monthView.data?.today ?? todayIso();
  const upcoming = useQuery<CalendarResponse>({
    queryKey: ['calendar', 'upcoming', today, filters],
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
    (e) => !['PAID', 'CANCELLED', 'INFO'].includes(e.status) && (e.date >= today || e.status === 'OVERDUE' || e.status === 'PARTIALLY_PAID'),
  );

  const openEvent = (e: CalendarEvent) => {
    setEditing(null);
    setSelected(e);
  };

  return (
    <>
      <div className="page-header">
        <h1>Calendário</h1>
        {canWrite(me) && (
          <Button onClick={() => { setSelected(null); setEditing(editing === 'new' ? null : 'new'); }} aria-expanded={editing === 'new'}>
            Novo evento
          </Button>
        )}
      </div>
      <p className="muted small">
        Vencimentos calculados a partir dos seus registos, mais os eventos que escrever. O calendário não cria despesas nem faz
        pagamentos, e não inventa datas fiscais nem valores. Fuso: {monthView.data?.timezone ?? me.household.timezone}.
      </p>

      {editing && <EventForm key={editing} me={me} eventId={editing === 'new' ? null : editing} onDone={() => { setEditing(null); setSelected(null); }} />}

      <div className="card form-row" role="group" aria-label="Filtros">
        <PersonSelect label="Pessoa" value={filters.personId} onChange={set('personId')} emptyLabel="Todas" />
        <SelectField label="Tipo" value={filters.source} onChange={set('source')}>
          <option value="">Todos</option>
          {Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <SelectField label="Estado" value={filters.status} onChange={set('status')}>
          <option value="">Todos</option>
          {Object.entries(STATUS_LABELS).map(([value, s]) => <option key={value} value={value}>{s.label}</option>)}
        </SelectField>
        <TextField label="Moeda" value={filters.currency} onChange={(v) => (v.length === 0 || v.length === 3) ? set('currency')(v.toUpperCase()) : setFilters({ ...filters, currency: v })} maxLength={3} placeholder="Todas" />
      </div>

      {selected && (
        <EventDetail
          me={me}
          event={selected}
          holder={personName(people.data, selected.personId, 'Agregado')}
          onClose={() => setSelected(null)}
          onEdit={(id) => { setSelected(null); setEditing(id); }}
        />
      )}

      <section aria-labelledby="month-title">
        <div className="spread calendar__bar">
          <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior">‹</Button>
          <h2 id="month-title" aria-live="polite">{monthName}</h2>
          <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mês seguinte">›</Button>
        </div>
        <ErrorAlert error={monthView.error} />
        {!monthView.data ? (
          !monthView.isError && <Loading />
        ) : (
          <>
            {monthView.data.totalsByCurrency.length > 0 && (
              <div className="grid grid--stats">
                {monthView.data.totalsByCurrency.map((t) => (
                  <StatCard
                    key={t.currency}
                    label={`Por pagar no mês ${t.currency}`}
                    value={money(t.toPay, t.currency)}
                    hint={t.withoutAmount > 0 ? `Mais ${t.withoutAmount} sem valor conhecido` : 'Sem contar duas vezes o que está numa fatura'}
                  />
                ))}
              </div>
            )}
            <div className="card calendar">
              <table className="calendar__grid">
                <caption className="visually-hidden">Eventos de {monthName}</caption>
                <thead>
                  <tr>{WEEKDAYS.map((d) => <th key={d} scope="col">{d}</th>)}</tr>
                </thead>
                <tbody>
                  {monthGrid(month).map((week, i) => (
                    <tr key={i}>
                      {week.map((date, j) => (
                        <td key={date ?? `pad-${i}-${j}`} className={date === today ? 'calendar__today' : undefined} data-empty={!date || !byDay.has(date) ? '' : undefined}>
                          {date && (
                            <>
                              <div className="calendar__day">
                                <time dateTime={date}>{Number(date.slice(8))}</time>
                                {date === today && <span className="visually-hidden"> (hoje)</span>}
                              </div>
                              <ul>
                                {(byDay.get(date) ?? []).map((e) => (
                                  <li key={e.id}>
                                    <button
                                      type="button"
                                      className={`calendar__event calendar__event--${e.status.toLowerCase()}`}
                                      onClick={() => openEvent(e)}
                                      aria-label={`${e.title}, ${formatDate(e.date, locale)}, ${statusLabel(e)}`}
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
        <h2 id="upcoming-title">Por resolver: atrasados (até {OVERDUE_DAYS} dias) e próximos {UPCOMING_DAYS} dias</h2>
        <ErrorAlert error={upcoming.error} />
        {!upcoming.data ? (
          !upcoming.isError && <Loading />
        ) : pending.length === 0 ? (
          <p className="empty small">Nada por resolver.</p>
        ) : (
          <DataTable
            caption="Vencimentos por resolver"
            rows={pending}
            rowKey={(e) => e.id}
            columns={[
              {
                header: 'Compromisso',
                cell: (e) => (
                  <>
                    <button type="button" className="link-button" onClick={() => openEvent(e)}>{e.title}</button>
                    <div className="small muted">{formatDate(e.date, locale)} · {SOURCE_LABELS[e.source]}{e.countsInTotal || e.direction !== 'OUT' ? '' : e.paidWithBenefit ? ' · cartão alimentação, fora do total' : ' · já contado noutra fatura'}</div>
                  </>
                ),
              },
              { header: 'Estado', cell: (e) => <span className={`badge ${STATUS_LABELS[e.status]?.badge ?? ''}`}>{statusLabel(e)}</span> },
              {
                header: 'Valor',
                numeric: true,
                cell: (e) => (e.outstanding && e.currency ? `${e.direction === 'IN' ? '+' : ''}${money(e.outstanding, e.currency)}` : 'por saber'),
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

function EventDetail({ me, event, holder, onClose, onEdit }: { me: Me; event: CalendarEvent; holder: string; onClose: () => void; onEdit: (id: string) => void }) {
  const writable = canWrite(me);
  const locale = me.household.locale;
  const refresh = useRefresh();
  const [newDate, setNewDate] = useState(event.date);
  const occurrence = useMutation({
    mutationFn: (body: { status?: 'PAID' | 'CANCELLED' | null; movedTo?: string | null }) =>
      api.put(`/calendar/events/${event.manual!.eventId}/occurrences/${event.manual!.nominalDate}`, body),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.del(`/calendar/events/${event.manual!.eventId}`),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  const endSeries = useMutation({
    mutationFn: () => api.post(`/calendar/events/${event.manual!.eventId}/end-series`),
    onSuccess: () => {
      refresh();
      onClose();
    },
  });
  // The server refuses a removal with a paid occurrence (409): then the series can be ended instead.
  const refusedBecausePaid = remove.error instanceof ApiError && remove.error.status === 409;
  const money = (v: string | null) => (v && event.currency ? formatMoney(v, event.currency, locale) : 'por saber');

  return (
    <section className="card form-card" aria-label={`Detalhe: ${event.title}`}>
      <div className="spread">
        <h2>{event.title}</h2>
        <Button variant="secondary" onClick={onClose}>Fechar</Button>
      </div>
      <p>
        <span className={`badge ${STATUS_LABELS[event.status]?.badge ?? ''}`}>{statusLabel(event)}</span>{' '}
        {formatDate(event.date, locale)} · {SOURCE_LABELS[event.source]} · {holder}
      </p>
      {event.direction !== 'NONE' && (
        <p>
          Valor: {money(event.amount)}
          {event.outstanding && event.outstanding !== event.amount ? ` · em falta: ${money(event.outstanding)}` : ''}
        </p>
      )}
      {event.detail && <p className="small muted">{event.detail}</p>}
      <ErrorAlert error={occurrence.error} />
      {event.manual ? (
        <>
          {writable && (
          <div className="row">
            {event.status !== 'PAID' && <Button onClick={() => occurrence.mutate({ status: 'PAID' })} busy={occurrence.isPending}>Marcar como concluído</Button>}
            {(event.status === 'PAID' || event.status === 'CANCELLED') && <Button variant="secondary" onClick={() => occurrence.mutate({ status: null })}>Reabrir</Button>}
            {event.status !== 'CANCELLED' && <Button variant="secondary" onClick={() => occurrence.mutate({ status: 'CANCELLED' })}>Cancelar esta data</Button>}
            <Button variant="secondary" onClick={() => onEdit(event.manual!.eventId)}>{event.manual.recurring ? 'Editar a série' : 'Editar'}</Button>
          </div>
          )}
          {writable && (
          <div className="form-row">
            <TextField label="Mudar só esta data para" type="date" value={newDate} onChange={setNewDate} />
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <Button variant="secondary" disabled={!newDate || newDate === event.date} onClick={() => occurrence.mutate({ movedTo: newDate })}>Mover</Button>
            </div>
          </div>
          )}
          {writable && (
            <div className="row">
              {!confirmingRemoval ? (
                <Button variant="secondary" onClick={() => setConfirmingRemoval(true)}>Remover evento</Button>
              ) : (
                <>
                  <span>Remover «{event.title}»? Não se pode desfazer.</span>
                  <Button variant="secondary" onClick={() => remove.mutate()} busy={remove.isPending}>Confirmar remoção</Button>
                  <Button variant="secondary" onClick={() => setConfirmingRemoval(false)}>Não remover</Button>
                </>
              )}
              {refusedBecausePaid && (
                <Button variant="secondary" onClick={() => endSeries.mutate()} busy={endSeries.isPending}>Terminar a série</Button>
              )}
            </div>
          )}
          {writable && <ErrorAlert error={remove.error ?? endSeries.error} />}
          <p className="small muted">Marcar como concluído não regista nenhuma despesa.</p>
        </>
      ) : (
        <>
          {event.expectedChargeId && (
            <>
              {writable && (
                <>
                  <MatchCharge me={me} event={event} onDone={onClose} />
                  <p className="small muted">Se esta cobrança não vai chegar, descarte-a:</p>
                  <DiscardCharge chargeId={event.expectedChargeId} label={`${event.title} de ${formatDate(event.date, locale)}`} onDone={onClose} />
                </>
              )}
            </>
          )}
          <Link to={event.link}>Ir para a origem</Link>
        </>
      )}
    </section>
  );
}

/** Says which recorded movement paid an expected charge. It creates nothing. */
export function MatchCharge({ me, event, onDone }: { me: Me; event: CalendarEvent; onDone: () => void }) {
  const locale = me.household.locale;
  const refresh = useRefresh();
  const [transactionId, setTransaction] = useState('');
  // Os movimentos mais antigos também podem ser o pagamento: pagina-se em vez de ficar nos 200 mais recentes.
  const recent = useInfiniteQuery({
    queryKey: ['transactions', 'match-options'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<{ items: Transaction[]; nextCursor: string | null }>(
        pageParam ? `/transactions?limit=200&cursor=${pageParam}` : '/transactions?limit=200',
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const match = useMutation({
    mutationFn: () => api.post(`/recurring/charges/${event.expectedChargeId}/match`, { transactionId }),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
  const options = (recent.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (t) => t.currency === event.currency && (t.kind === 'EXPENSE' || t.kind === 'INCOME') && !t.reversalOfId,
  );
  return (
    <div className="form-row">
      <SelectField label="Já foi pago? Escolha o movimento" value={transactionId} onChange={setTransaction}>
        <option value="">Escolher…</option>
        {options.map((t) => (
          <option key={t.id} value={t.id}>
            {formatDate(t.date, locale)} · {t.description} · {formatMoney(t.amount, t.currency, locale)}
          </option>
        ))}
      </SelectField>
      <div className="field" style={{ justifyContent: 'flex-end' }}>
        <Button variant="secondary" disabled={!transactionId} busy={match.isPending} onClick={() => match.mutate()}>
          Ligar ao pagamento
        </Button>
      </div>
      <ErrorAlert error={match.error} />
      {recent.hasNextPage && (
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <Button variant="secondary" busy={recent.isFetchingNextPage} onClick={() => void recent.fetchNextPage()}>
            Mais movimentos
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
    queryFn: () => api.get<ManualEvent>(`/calendar/events/${eventId}`),
    enabled: eventId !== null,
    staleTime: 0,
  });
  if (eventId && !existing.data) return existing.isError ? <ErrorAlert error={existing.error} /> : <Loading />;
  return <EventFields me={me} eventId={eventId} event={existing.data ?? null} onDone={onDone} />;
}

function EventFields({ me, eventId, event, onDone }: { me: Me; eventId: string | null; event: ManualEvent | null; onDone: () => void }) {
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
        ? api.patch(`/calendar/events/${eventId}`, { ...body, ...(cancelSeries ? { isCancelled: true } : {}) })
        : api.post('/calendar/events', { ...body, idempotencyKey });
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const dirty = useIsDirty([JSON.stringify(f)]);
  return (
    <FormCard dirty={dirty}
      title={eventId ? 'Editar evento' : 'Novo evento'}
      hint="Escreva as datas que conhece (por exemplo o prazo do IRS ou do IRPF). Nada é preenchido automaticamente."
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate(false)}
      onCancel={onDone}
    >
      <div className="form-row">
        <TextField label="Título" value={f.title} onChange={set('title')} required maxLength={140} />
        <SelectField label="Categoria" value={f.kind} onChange={set('kind')}>
          <option value="TAX">Obrigação fiscal</option>
          <option value="INSURANCE">Seguro</option>
          <option value="OTHER">Outro</option>
        </SelectField>
        <TextField label="Data (ou primeira data)" type="date" value={f.startDate} onChange={set('startDate')} required />
        <SelectField label="Repetição" value={f.frequency} onChange={set('frequency')}>
          <option value="">Só uma vez</option>
          <option value="WEEKLY">Semanal</option>
          <option value="MONTHLY">Mensal</option>
          <option value="QUARTERLY">Trimestral</option>
          <option value="SEMIANNUAL">Semestral</option>
          <option value="ANNUAL">Anual</option>
        </SelectField>
        {f.frequency && <TextField label="Até (opcional)" type="date" value={f.endDate} onChange={set('endDate')} />}
      </div>
      <div className="form-row">
        <MoneyField label="Valor (opcional)" currency={f.currency} prefilled={storedAmount} value={f.amount} onChange={set('amount')} placeholder="Desconhecido" />
        <TextField label="Moeda" value={f.currency} onChange={set('currency')} maxLength={3} pattern="[A-Za-z]{3}" />
        <SelectField label="O valor é" value={f.amountIsEstimate ? '1' : '0'} onChange={(v) => setF({ ...f, amountIsEstimate: v === '1' })}>
          <option value="1">Uma estimativa</option>
          <option value="0">Confirmado</option>
        </SelectField>
        <PersonSelect label="De quem" value={f.personId} onChange={set('personId')} emptyLabel="Do agregado" />
      </div>
      <TextField label="Notas (opcional)" value={f.description} onChange={set('description')} maxLength={1000} />
      {eventId && (
        <p>
          {/* Not a form submit: the amount has to be checked here too. */}
          <Button variant="secondary" disabled={!amountReadable || save.isPending} onClick={() => save.mutate(true)}>
            Terminar a série
          </Button>{' '}
          <span className="small muted">Mantém as datas já marcadas; deixa de mostrar as outras.</span>
        </p>
      )}
    </FormCard>
  );
}
