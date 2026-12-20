import { canWrite } from '../lib/permissions';
import { addIsoDays } from '../lib/calendar';
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient, useQuery } from '@tanstack/react-query';
import { api, ApiError, type InboxItem, type Me } from '../lib/api';
import { formatDate, formatMoney, todayIso } from '../lib/format';
import { QueryState } from '../ui';

/**
 * Financial Inbox.
 *
 * O utilizador não procura problemas espalhados pelo sistema — o sistema traz
 * os problemas até ele, cada um com a sua evidência e uma ação possível.
 *
 * O estado nunca é comunicado só por cor: cada severidade tem texto e forma.
 */

const SEVERITY: Record<string, { label: string; className: string }> = {
  HIGH: { label: 'Atenção', className: 'badge--negative' },
  MEDIUM: { label: 'A rever', className: 'badge--warning' },
  LOW: { label: 'Informativo', className: 'badge--info' },
  INFO: { label: 'Nota', className: 'badge--neutral' },
};

const KIND_LABELS: Record<string, string> = {
  DISCREPANCY: 'Divergência',
  MISSING_CHARGE: 'Cobrança em falta',
  UNCATEGORIZED: 'Por categorizar',
  BENEFIT_VALIDITY: 'Saldo alimentação a expirar',
  POSSIBLE_DUPLICATE: 'Possível duplicado',
  PENDING_RECONCILIATION: 'Conciliação pendente',
  CONTRACT_EXPIRING: 'Contrato a expirar',
  NEW_SUBSCRIPTION: 'Nova subscrição',
};

/** Motivos que o utilizador pode escolher para uma divergência (issue #286). */
const ANSWER_LABELS: Record<string, string> = {
  CONTRACT_CHANGE: 'Alteração contratual',
  HIGHER_CONSUMPTION: 'Consumo maior',
  UNDUE_CHARGE: 'Cobrança indevida',
  PERIOD_SETTLEMENT: 'Acerto de período',
  EXCEPTIONAL_EXPENSE: 'Despesa excecional',
  DONT_KNOW: 'Não sei',
  OTHER: 'Outro motivo',
};

/**
 * Pergunta ao utilizador o motivo de uma divergência. Guarda a resposta com trilha
 * de auditoria; não altera o débito, a fatura nem o contrato.
 */
function AnswerForm({ item, onSaved }: { item: InboxItem; onSaved: () => void }) {
  const [answer, setAnswer] = useState(item.answer ?? '');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => api.patch(`/inbox/${item.id}/answer`, { answer, note: note.trim() || undefined }),
    onSuccess: onSaved,
  });
  const error = save.error
    ? save.error instanceof ApiError
      ? save.error.message
      : 'Não foi possível guardar o motivo. Tente de novo.'
    : null;

  return (
    <form
      className="stack"
      style={{ marginTop: 'var(--space-4)' }}
      onSubmit={(event) => {
        event.preventDefault();
        if (answer) save.mutate();
      }}
    >
      <label className="small">
        Qual é o motivo?
        <select value={answer} onChange={(event) => setAnswer(event.target.value)} required>
          <option value="" disabled>
            Escolha um motivo
          </option>
          {Object.entries(ANSWER_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="small">
        Explicação (opcional; obrigatória para «Outro motivo»)
        <input
          type="text"
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <div className="row">
        <button type="submit" disabled={!answer || save.isPending}>
          {save.isPending ? 'A guardar…' : 'Guardar motivo'}
        </button>
        {item.answer && (
          <span className="small muted">Motivo guardado: {ANSWER_LABELS[item.answer] ?? item.answer}</span>
        )}
      </div>
      {error && (
        <p role="alert" className="small">
          {error}
        </p>
      )}
    </form>
  );
}

interface DeadlineAlertItem {
  id: string;
  title: string;
  date: string;
  outstanding: string | null;
  currency: string | null;
  daysLeft: number;
  link: string;
}

function deadlineText(daysLeft: number): string {
  if (daysLeft < 0) return `Em atraso há ${-daysLeft} ${-daysLeft === 1 ? 'dia' : 'dias'}`;
  if (daysLeft === 0) return 'Vence hoje';
  return `Vence em ${daysLeft} ${daysLeft === 1 ? 'dia' : 'dias'}`;
}

/**
 * Money still to pay that is overdue or due soon (C5, issue #28). Read-only:
 * the server computes it on each request, so there is nothing to dismiss or repeat.
 */
function DeadlineAlerts({ locale }: { locale: string }) {
  const alerts = useQuery({
    queryKey: ['calendar-alerts'],
    queryFn: () => api.get<{ days: number; items: DeadlineAlertItem[] }>('/calendar/alerts'),
  });
  if (alerts.isError) return <p className="small muted">Não foi possível carregar os prazos a cumprir.</p>;
  if (!alerts.data || alerts.data.items.length === 0) return null;
  return (
    <section className="card" aria-labelledby="deadlines-title">
      <h2 id="deadlines-title">Prazos a cumprir</h2>
      <p className="small muted">Pagamentos por fazer, em atraso ou com vencimento nos próximos {alerts.data.days} dias.</p>
      <ul className="list-plain">
        {alerts.data.items.map((a) => (
          <li key={a.id}>
            <strong>{a.title}</strong>{' '}
            <span className={a.daysLeft < 0 ? 'badge badge--negative' : 'badge badge--warning'}>{deadlineText(a.daysLeft)}</span>
            <div className="small muted">
              {formatDate(a.date, locale)} ·{' '}
              {a.outstanding && a.currency ? formatMoney(a.outstanding, a.currency, locale) : 'valor por confirmar'} ·{' '}
              <a href={a.link}>Abrir origem</a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function InboxPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  // Resolving or running checks writes on the server (ADR-0020): read-only members only read.
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);

  // A fila chega por páginas: "Carregar mais" pede a seguinte, nunca a trunca em silêncio.
  const inbox = useInfiniteQuery({
    queryKey: ['inbox'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<{ items: InboxItem[]; nextCursor: string | null }>(pageParam ? `/inbox?cursor=${pageParam}` : '/inbox'),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['inbox'] });
    void queryClient.invalidateQueries({ queryKey: ['inbox-counts'] });
  };

  const runChecks = useMutation({
    mutationFn: () => api.post('/inbox/run-checks', {}),
    onSuccess: invalidate,
  });

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'RESOLVED' | 'DISMISSED' }) =>
      api.patch(`/inbox/${id}/resolve`, { action }),
    onSuccess: invalidate,
  });

  const snooze = useMutation({
    mutationFn: (id: string) => {
      return api.patch(`/inbox/${id}/snooze`, { until: addIsoDays(todayIso(), 7) });
    },
    onSuccess: invalidate,
  });

  const items = inbox.data?.pages.flatMap((page) => page.items);
  if (!items) return <QueryState query={inbox}>{() => null}</QueryState>;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Precisa de atenção</h1>
          <p className="muted small" style={{ margin: 0 }}>
            O que o sistema encontrou e ainda não foi resolvido.
          </p>
        </div>
        {writable && (
          <button
            className="secondary"
            onClick={() => runChecks.mutate()}
            disabled={runChecks.isPending}
          >
            {runChecks.isPending ? 'A verificar…' : 'Verificar agora'}
          </button>
        )}
      </div>

      <DeadlineAlerts locale={locale} />

      {items.length === 0 ? (
        <div className="card empty">
          <p>Nada precisa da sua atenção.</p>
          <p className="small">
            Quando o sistema encontrar uma divergência, uma cobrança em falta ou algo por
            categorizar, aparece aqui — sempre com a evidência que sustenta a conclusão.
          </p>
        </div>
      ) : (
        <div className="stack">
          {items.map((item) => {
            const severity = SEVERITY[item.severity] ?? SEVERITY.INFO!;
            const isOpen = expanded === item.id;

            return (
              <article className="card" key={item.id}>
                <div className="spread">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ marginBottom: 'var(--space-1)' }}>
                      <span className={`badge ${severity.className}`}>{severity.label}</span>
                      <span className="badge badge--neutral">
                        {KIND_LABELS[item.kind] ?? item.kind}
                      </span>
                      {item.financialImpact && item.currency && (
                        <span className="small muted">
                          impacto {formatMoney(item.financialImpact, item.currency, locale)}
                        </span>
                      )}
                    </div>
                    <h2 style={{ margin: 0 }}>{item.title}</h2>
                    {item.description && (
                      <p className="small muted" style={{ margin: 'var(--space-1) 0 0' }}>
                        {item.description}
                      </p>
                    )}
                  </div>
                </div>

                {item.evidence && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <button
                      className="secondary"
                      style={{ padding: '2px 8px' }}
                      onClick={() => setExpanded(isOpen ? null : item.id)}
                      aria-expanded={isOpen}
                    >
                      {isOpen ? 'Esconder evidência' : 'Ver evidência'}
                    </button>

                    {isOpen && (
                      <div
                        className="card"
                        style={{
                          marginTop: 'var(--space-3)',
                          background: 'var(--color-surface-sunken)',
                        }}
                      >
                        <p style={{ marginTop: 0 }}>{item.evidence.explanation}</p>

                        <div className="table-wrap">
                          <table>
                            <tbody>
                              {item.evidence.expectedAmount && item.currency && (
                                <tr>
                                  <td className="muted">Esperado</td>
                                  <td className="num">
                                    {formatMoney(item.evidence.expectedAmount, item.currency, locale)}
                                  </td>
                                </tr>
                              )}
                              {item.evidence.actualAmount && item.currency && (
                                <tr>
                                  <td className="muted">Real</td>
                                  <td className="num">
                                    {formatMoney(item.evidence.actualAmount, item.currency, locale)}
                                  </td>
                                </tr>
                              )}
                              {item.evidence.deltaAmount && item.currency && (
                                <tr>
                                  <td className="muted">Diferença</td>
                                  <td className="num">
                                    {formatMoney(item.evidence.deltaAmount, item.currency, locale)}
                                    {item.evidence.deltaPercent &&
                                      ` (${Number(item.evidence.deltaPercent).toFixed(1).replace('.', ',')}%)`}
                                  </td>
                                </tr>
                              )}
                              <tr>
                                <td className="muted">Detetado por</td>
                                <td className="num small">
                                  {item.evidence.detectedByRule ?? '—'}
                                  {item.evidence.ruleVersion !== null &&
                                    ` v${item.evidence.ruleVersion}`}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <p className="small muted" style={{ marginBottom: 0 }}>
                          Regra determinística e versionada. O resultado é reproduzível — não
                          vem de um modelo.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {writable && item.kind === 'DISCREPANCY' && (
                  <AnswerForm key={`${item.id}:${item.answer ?? ''}`} item={item} onSaved={invalidate} />
                )}

                {writable && (
                <div className="row" style={{ marginTop: 'var(--space-4)' }}>
                  <button
                    onClick={() => resolve.mutate({ id: item.id, action: 'RESOLVED' })}
                    disabled={resolve.isPending}
                  >
                    Resolvido
                  </button>
                  <button
                    className="secondary"
                    onClick={() => snooze.mutate(item.id)}
                    disabled={snooze.isPending}
                  >
                    Adiar 7 dias
                  </button>
                  <button
                    className="secondary"
                    onClick={() => resolve.mutate({ id: item.id, action: 'DISMISSED' })}
                    disabled={resolve.isPending}
                  >
                    Ignorar
                  </button>
                </div>
                )}
              </article>
            );
          })}
          {inbox.hasNextPage && (
            <button type="button" className="secondary" disabled={inbox.isFetchingNextPage} onClick={() => void inbox.fetchNextPage()}>
              Carregar mais
            </button>
          )}
        </div>
      )}
    </>
  );
}
