import { Link } from 'react-router-dom';
import { canWrite } from '../../../lib/permissions';
import { addIsoDays } from '../../../lib/calendar';
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type InboxItem, type Me } from '../../../lib/api';
import { formatDate, formatMoney, formatPercent, todayIso } from '../../../lib/format';
import { ConfirmDialog, Badge, Button, Checkbox, EmptyState, ErrorAlert, QueryState, SelectField, TextField } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Financial Inbox.
 *
 * O utilizador não procura problemas espalhados pelo sistema — o sistema traz
 * os problemas até ele, cada um com a sua evidência e uma ação possível.
 *
 * O estado nunca é comunicado só por cor: cada severidade tem texto e forma.
 */

const SEVERITY_TONE: Record<string, 'negative' | 'warning' | 'info' | 'neutral'> = {
  HIGH: 'negative',
  MEDIUM: 'warning',
  LOW: 'info',
  INFO: 'neutral',
};

/** Motivos que o utilizador pode escolher para uma divergência (issue #286). */
const ANSWER_KEYS = [
  'CONTRACT_CHANGE',
  'HIGHER_CONSUMPTION',
  'UNDUE_CHARGE',
  'PERIOD_SETTLEMENT',
  'EXCEPTIONAL_EXPENSE',
  'DONT_KNOW',
  'OTHER',
] as const;

/**
 * Pergunta ao utilizador o motivo de uma divergência. Guarda a resposta com trilha
 * de auditoria; não altera o débito, a fatura nem o contrato.
 */
function AnswerForm({ item, onSaved }: { item: InboxItem; onSaved: () => void }) {
  const { t } = useTranslation('inbox');
  const [answer, setAnswer] = useState(item.answer ?? '');
  const [note, setNote] = useState('');
  const [applyToGroup, setApplyToGroup] = useState(false);
  const groupSize = item.group?.size ?? 1;
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/finance/inbox/${item.id}/answer`, {
        answer,
        note: note.trim() || undefined,
        // Sent only when the person chose it; the server decides which alerts form the group.
        ...(applyToGroup && groupSize > 1 ? { applyToGroup: true } : {}),
      }),
    onSuccess: onSaved,
  });

  return (
    <form
      className="stack inbox-answer"
      onSubmit={(event) => {
        event.preventDefault();
        if (answer) save.mutate();
      }}
    >
      <SelectField label={t('answerForm.reason')} value={answer} onChange={setAnswer} required>
        <option value="" disabled>
          {t('answerForm.choose')}
        </option>
        {ANSWER_KEYS.map((value) => (
          <option key={value} value={value}>
            {t(`answer.${value}`)}
          </option>
        ))}
      </SelectField>
      <TextField label={t('answerForm.note')} maxLength={500} value={note} onChange={setNote} />
      {groupSize > 1 && (
        <Checkbox
          label={t('answerForm.applyToGroup', { count: groupSize })}
          hint={t('answerForm.applyToGroupHint')}
          checked={applyToGroup}
          onChange={setApplyToGroup}
        />
      )}
      <div className="row">
        <Button type="submit" disabled={!answer} busy={save.isPending} busyLabel={t('answerForm.saving')}>
          {t('answerForm.save')}
        </Button>
        {item.answer && (
          <span className="small muted">
            {t('answerForm.saved', { reason: t(`answer.${item.answer}`, { defaultValue: item.answer }) })}
          </span>
        )}
      </div>
      <ErrorAlert error={save.error} />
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

function DeadlineText({ daysLeft }: { daysLeft: number }) {
  const { t } = useTranslation('inbox');
  if (daysLeft < 0) return <>{t('deadlines.overdue', { count: -daysLeft })}</>;
  if (daysLeft === 0) return <>{t('deadlines.today')}</>;
  return <>{t('deadlines.dueIn', { count: daysLeft })}</>;
}

/**
 * Money still to pay that is overdue or due soon (C5, issue #28). Read-only:
 * the server computes it on each request, so there is nothing to dismiss or repeat.
 */
function DeadlineAlerts({ locale }: { locale: string }) {
  const { t } = useTranslation('inbox');
  const alerts = useQuery({
    queryKey: queryKeys.calendarAlerts.all,
    queryFn: () => api.get<{ days: number; items: DeadlineAlertItem[] }>('/finance/calendar/alerts'),
  });
  if (alerts.isError) return <p className="small muted">{t('deadlines.loadError')}</p>;
  if (!alerts.data || alerts.data.items.length === 0) return null;
  return (
    <section className="card" aria-labelledby="deadlines-title">
      <h2 id="deadlines-title">{t('deadlines.title')}</h2>
      <p className="small muted">{t('deadlines.intro', { days: alerts.data.days })}</p>
      <ul className="list-plain">
        {alerts.data.items.map((a) => (
          <li key={a.id}>
            <strong>{a.title}</strong>{' '}
            <Badge tone={a.daysLeft < 0 ? 'negative' : 'warning'}>
              <DeadlineText daysLeft={a.daysLeft} />
            </Badge>
            <div className="small muted">
              {formatDate(a.date, locale)} ·{' '}
              {a.outstanding && a.currency ? formatMoney(a.outstanding, a.currency, locale) : t('deadlines.noAmount')} ·{' '}
              <Link to={a.link}>{t('deadlines.openSource')}</Link>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** How long «Adiar» hides an alert. */
const SNOOZE_DAYS = 7;

export function InboxPage({ me }: { me: Me }) {
  const { t } = useTranslation('inbox');
  const locale = me.household.locale;
  // Resolving or running checks writes on the server (ADR-0020): read-only members only read.
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);

  // A fila chega por páginas: "Carregar mais" pede a seguinte, nunca a trunca em silêncio.
  const inbox = useInfiniteQuery({
    queryKey: queryKeys.inbox.all,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<{ items: InboxItem[]; nextCursor: string | null }>(
        pageParam ? `/finance/inbox?cursor=${encodeURIComponent(pageParam)}` : '/finance/inbox',
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.inbox.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.inboxCounts.all });
  };

  const runChecks = useMutation({
    mutationFn: () => api.post('/finance/inbox/run-checks', {}),
    onSuccess: invalidate,
  });

  const resolve = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'RESOLVED' | 'DISMISSED' }) => api.patch(`/finance/inbox/${id}/resolve`, { action }),
    onSuccess: invalidate,
  });

  // Both end the alert for good, so each is confirmed first (FIN-056).
  const [closing, setClosing] = useState<{ id: string; title: string; action: 'RESOLVED' | 'DISMISSED' } | null>(null);

  const snooze = useMutation({
    mutationFn: (id: string) => {
      return api.patch(`/finance/inbox/${id}/snooze`, { until: addIsoDays(todayIso(), SNOOZE_DAYS) });
    },
    onSuccess: invalidate,
  });

  const items = inbox.data?.pages.flatMap((page) => page.items);
  if (!items) return <QueryState query={inbox}>{() => null}</QueryState>;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{t('title')}</h1>
          <p className="muted small flush">{t('intro')}</p>
        </div>
        {writable && (
          <Button variant="secondary" busy={runChecks.isPending} busyLabel={t('checking')} onClick={() => runChecks.mutate()}>
            {t('check')}
          </Button>
        )}
      </div>

      <DeadlineAlerts locale={locale} />

      <ErrorAlert error={runChecks.error} />

      {items.length === 0 ? (
        <EmptyState title={t('empty.title')}>{t('empty.hint')}</EmptyState>
      ) : (
        <div className="stack">
          {items.map((item) => {
            const severityKey = item.severity in SEVERITY_TONE ? item.severity : 'INFO';
            const severityTone = SEVERITY_TONE[severityKey] ?? 'neutral';
            const isOpen = expanded === item.id;

            return (
              <article className="card" key={item.id}>
                <div className="spread">
                  <div className="inbox-card-main">
                    <div className="row inbox-badges">
                      <Badge tone={severityTone}>{t(`severity.${severityKey}`)}</Badge>
                      <Badge>{t(`kind.${item.kind}`, { defaultValue: item.kind })}</Badge>
                      {item.financialImpact && item.currency && (
                        <span className="small muted">
                          {t('impact', { amount: formatMoney(item.financialImpact, item.currency, locale) })}
                        </span>
                      )}
                    </div>
                    <h2 className="flush">{item.title}</h2>
                    {item.description && <p className="small muted inbox-desc">{item.description}</p>}
                  </div>
                </div>

                {item.evidence && (
                  <div className="inbox-evidence">
                    <Button
                      variant="secondary"
                      className="inbox-expand"
                      onClick={() => setExpanded(isOpen ? null : item.id)}
                      aria-expanded={isOpen}
                    >
                      {isOpen ? t('evidence.hide') : t('evidence.show')}
                    </Button>

                    {isOpen && (
                      <div className="card inbox-evidence-card">
                        <p className="flush">{item.evidence.explanation}</p>

                        <div className="table-wrap">
                          <table>
                            <tbody>
                              {item.evidence.expectedAmount && item.currency && (
                                <tr>
                                  <td className="muted">{t('evidence.expected')}</td>
                                  <td className="num">{formatMoney(item.evidence.expectedAmount, item.currency, locale)}</td>
                                </tr>
                              )}
                              {item.evidence.actualAmount && item.currency && (
                                <tr>
                                  <td className="muted">{t('evidence.actual')}</td>
                                  <td className="num">{formatMoney(item.evidence.actualAmount, item.currency, locale)}</td>
                                </tr>
                              )}
                              {item.evidence.deltaAmount && item.currency && (
                                <tr>
                                  <td className="muted">{t('evidence.delta')}</td>
                                  <td className="num">
                                    {formatMoney(item.evidence.deltaAmount, item.currency, locale)}
                                    {item.evidence.deltaPercent && ` (${formatPercent(item.evidence.deltaPercent, locale)})`}
                                  </td>
                                </tr>
                              )}
                              {item.context?.provider && (
                                <tr>
                                  <td className="muted">{t('evidence.provider')}</td>
                                  <td>{item.context.provider.name}</td>
                                </tr>
                              )}
                              {item.context?.contract && (
                                <tr>
                                  <td className="muted">{t('evidence.contract')}</td>
                                  <td>{item.context.contract.name}</td>
                                </tr>
                              )}
                              {item.context?.period && (
                                <tr>
                                  <td className="muted">{t('evidence.period')}</td>
                                  <td>
                                    {formatDate(item.context.period.start, locale)}
                                    {item.context.period.end !== item.context.period.start &&
                                      ` – ${formatDate(item.context.period.end, locale)}`}
                                  </td>
                                </tr>
                              )}
                              {item.context?.amounts.billed && item.context.amounts.currency && (
                                <tr>
                                  <td className="muted">{t('evidence.billed')}</td>
                                  <td className="num">{formatMoney(item.context.amounts.billed, item.context.amounts.currency, locale)}</td>
                                </tr>
                              )}
                              {item.context?.amounts.debited && item.context.amounts.currency && (
                                <tr>
                                  <td className="muted">{t('evidence.debited')}</td>
                                  <td className="num">
                                    {formatMoney(item.context.amounts.debited, item.context.amounts.currency, locale)}
                                  </td>
                                </tr>
                              )}
                              {item.context && item.context.documents.length > 0 && (
                                <tr>
                                  <td className="muted">{t('evidence.documents')}</td>
                                  <td>{item.context.documents.map((d) => d.label).join(', ')}</td>
                                </tr>
                              )}
                              <tr>
                                <td className="muted">{t('evidence.detectedBy')}</td>
                                <td className="num small">
                                  {item.evidence.detectedByRule ?? '—'}
                                  {item.evidence.ruleVersion !== null && ` v${item.evidence.ruleVersion}`}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <p className="small muted flush">{t('evidence.rule')}</p>
                      </div>
                    )}
                  </div>
                )}

                {writable && item.kind === 'DISCREPANCY' && (
                  <AnswerForm key={`${item.id}:${item.answer ?? ''}`} item={item} onSaved={invalidate} />
                )}

                {writable && (
                  <div className="row inbox-actions">
                    <Button onClick={() => setClosing({ id: item.id, title: item.title, action: 'RESOLVED' })} disabled={resolve.isPending}>
                      {t('resolved')}
                    </Button>
                    <Button variant="secondary" onClick={() => snooze.mutate(item.id)} disabled={snooze.isPending}>
                      {t('snooze')}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setClosing({ id: item.id, title: item.title, action: 'DISMISSED' })}
                      disabled={resolve.isPending}
                    >
                      {t('ignore')}
                    </Button>
                  </div>
                )}
                {writable && <ErrorAlert error={resolve.error ?? snooze.error} />}
              </article>
            );
          })}
          {/* A page that fails to load keeps the items already shown, and says why the next ones did not come (WEB-07-12). */}
          {inbox.isError && <ErrorAlert error={inbox.error} />}
          {inbox.hasNextPage && (
            <Button variant="secondary" disabled={inbox.isFetchingNextPage} onClick={() => void inbox.fetchNextPage()}>
              {t('loadMore')}
            </Button>
          )}
        </div>
      )}
      {closing && (
        <ConfirmDialog
          title={closing.action === 'RESOLVED' ? t('confirmClose.resolveTitle') : t('confirmClose.dismissTitle')}
          confirmLabel={closing.action === 'RESOLVED' ? t('confirmClose.resolveConfirm') : t('confirmClose.dismissConfirm')}
          onCancel={() => setClosing(null)}
          onConfirm={() => {
            setClosing(null);
            resolve.mutate({ id: closing.id, action: closing.action });
          }}
        >
          <p>{t('confirmClose.body', { title: closing.title })}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
