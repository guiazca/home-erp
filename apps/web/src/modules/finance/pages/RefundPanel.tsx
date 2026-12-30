import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import { formatDate, formatMoney } from '../../../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';
import { hasValue, type RefundCandidate, type RefundCandidates, type RefundDetail, type RefundLinkRow } from '../../../lib/refunds';
import { canWrite } from '../../../lib/permissions';
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorAlert,
  Loading,
  MoneyField,
  QueryState,
  StatCard,
  TextField,
  UnsavedChangesGuard,
  useIsDirty,
} from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/** Queries whose figures change when a link is made or undone. */
const AFFECTED = [
  queryKeys.refunds.all,
  queryKeys.refundCandidates.all,
  queryKeys.transactions.all,
  queryKeys.dashboard.all,
  queryKeys.reportMonthly.all,
  queryKeys.reportAnnual.all,
  queryKeys.budget.all,
];

/**
 * Refunds of one movement (ADR-0019). For a credit, the user may ask for
 * candidate expenses and say how much refunds each; nothing is filled in or
 * linked without an explicit action. For an expense: gross, refunds and net.
 */
export function RefundPanel({ me, transactionId, onClose }: { me: Me; transactionId: string; onClose: () => void }) {
  const { t } = useTranslation('refunds');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [searching, setSearching] = useState(false);
  const [unlinking, setUnlinking] = useState<RefundLinkRow | null>(null);

  // The panel opens above the list: bring it, and the keyboard, to it.
  const panel = useRef<HTMLElement>(null);
  // Closing the panel removes its focused button: the focus goes back to the element that opened it.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.scrollIntoView?.({ block: 'start' });
    panel.current?.focus({ preventScroll: true });
    return () => opener?.focus?.();
  }, []);

  const detail = useQuery<RefundDetail>({
    queryKey: queryKeys.refunds.ofTransaction(transactionId),
    queryFn: () => api.get<RefundDetail>(`/finance/transactions/${transactionId}/refunds`),
  });
  const refresh = () => {
    for (const queryKey of AFFECTED) void queryClient.invalidateQueries({ queryKey });
  };
  const unlink = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.post(`/finance/refunds/links/${v.id}/unlink`, { reason: v.reason }),
    onSuccess: refresh,
  });

  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="card stack"
      aria-labelledby="refund-panel-title"
      style={{ marginBottom: 'var(--space-4)' }}
    >
      <div className="spread">
        <h2 id="refund-panel-title" style={{ margin: 0 }}>
          {t('title')}
        </h2>
        <Button variant="secondary" onClick={onClose}>
          {t('close')}
        </Button>
      </div>

      <QueryState query={detail}>
        {(d) => {
          const money = (v: string) => formatMoney(v, d.currency, locale);
          return (
            <>
              <p style={{ margin: 0 }}>
                <strong>{d.description}</strong> <span className="muted">· {formatDate(d.date, locale)}</span>
              </p>
              <div className="grid grid--stats">
                {d.role === 'CREDIT' ? (
                  <>
                    <StatCard label={t('stats.received')} value={money(d.received)} />
                    <StatCard label={t('stats.identified')} value={money(d.linked)} hint={t('stats.identifiedHint')} />
                    <StatCard label={t('stats.unidentified')} value={money(d.unidentified)} hint={t('stats.unidentifiedHint')} />
                  </>
                ) : (
                  <>
                    <StatCard label={t('stats.gross')} value={money(d.gross)} />
                    {hasValue(d.reversed) && <StatCard label={t('stats.reversed')} value={money(d.reversed)} />}
                    <StatCard label={t('stats.refunded')} value={money(d.refunded)} />
                    <StatCard label={t('stats.net')} value={money(d.net)} />
                  </>
                )}
              </div>

              <ErrorAlert error={unlink.error} />
              {d.links.length === 0 ? (
                <p className="small muted" style={{ margin: 0 }}>
                  {t('noLinks')}
                </p>
              ) : (
                <DataTable<RefundLinkRow>
                  caption={t('linksCaption')}
                  rows={d.links}
                  rowKey={(l) => l.id}
                  columns={[
                    {
                      header: d.role === 'CREDIT' ? t('columns.expense') : t('columns.receivedMoney'),
                      cell: (l) => (
                        <>
                          {l.other.description}
                          <div className="small muted">{formatDate(l.other.date, locale)}</div>
                          {l.active && l.beforePurchase && <div className="small negative">{t('beforePurchase')}</div>}
                        </>
                      ),
                    },
                    { header: t('columns.amount'), numeric: true, cell: (l) => money(l.amount) },
                    {
                      header: t('columns.state'),
                      cell: (l) =>
                        l.active ? (
                          <span className="badge badge--positive">{t('active')}</span>
                        ) : (
                          <>
                            <span className="badge badge--neutral">{t('undone')}</span>
                            <div className="small muted">{l.unlinkReason}</div>
                          </>
                        ),
                    },
                    {
                      header: t('columns.action'),
                      cell: (l) =>
                        l.active && canWrite(me) ? (
                          <Button
                            variant="secondary"
                            onClick={() => setUnlinking(l)}
                            aria-label={t('undoAria', { description: l.other.description })}
                          >
                            {t('undo')}
                          </Button>
                        ) : (
                          '—'
                        ),
                    },
                  ]}
                />
              )}

              {d.role === 'CREDIT' && d.linkable && !searching && canWrite(me) && (
                <div>
                  <Button onClick={() => setSearching(true)}>{t('identify')}</Button>
                </div>
              )}
              {d.role === 'CREDIT' && d.linkable && searching && (
                <Distribution
                  creditId={d.transactionId}
                  unidentified={money(d.unidentified)}
                  locale={locale}
                  onDone={() => {
                    setSearching(false);
                    refresh();
                  }}
                  onCancel={() => setSearching(false)}
                />
              )}
              {d.role === 'EXPENSE' && (
                <p className="small muted" style={{ margin: 0 }}>
                  {t('expenseHint')}
                </p>
              )}
            </>
          );
        }}
      </QueryState>

      {unlinking && (
        <ConfirmDialog
          title={t('undoDialog.title')}
          confirmLabel={t('undoDialog.confirm')}
          danger
          reasonLabel={t('undoDialog.reason')}
          onCancel={() => setUnlinking(null)}
          onConfirm={(reason) => {
            const id = unlinking.id;
            setUnlinking(null);
            unlink.mutate({ id, reason });
          }}
        >
          <p>{t('undoDialog.body', { description: unlinking.other.description })}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

function Distribution({
  creditId,
  unidentified,
  locale,
  onDone,
  onCancel,
}: {
  creditId: string;
  unidentified: string;
  locale: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('refunds');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  // Chosen expenses stay listed even when a new search no longer returns them.
  const [chosen, setChosen] = useState<Record<string, RefundCandidate>>({});

  const candidates = useQuery<RefundCandidates>({
    queryKey: queryKeys.refundCandidates.list(creditId, search),
    queryFn: () =>
      api.get<RefundCandidates>(`/finance/refunds/candidates?creditId=${creditId}${search ? `&search=${encodeURIComponent(search)}` : ''}`),
  });

  const setAmount = (item: RefundCandidate, value: string) => {
    setAmounts((a) => ({ ...a, [item.transactionId]: value }));
    setChosen((c) => ({ ...c, [item.transactionId]: item }));
  };
  const filled = Object.entries(amounts).filter(([, v]) => v.trim() !== '');

  const link = useMutation({
    mutationFn: () =>
      api.post('/finance/refunds/links', {
        creditTransactionId: creditId,
        allocations: filled.map(([expenseTransactionId, amount]) => {
          const { currency, eligible } = chosen[expenseTransactionId]!;
          return { expenseTransactionId, amount: toApiDecimal(amount, amountRule(currency), amountFieldText(eligible, currency)) };
        }),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: onDone,
  });

  const listed = candidates.data?.items ?? [];
  const kept = filled.map(([id]) => chosen[id]!).filter((c) => c && !listed.some((l) => l.transactionId === c.transactionId));
  const rows = [...kept, ...listed];
  const planOf = (item: RefundCandidate) => rows.filter((r) => r.installment?.planId === item.installment?.planId);

  const dirty = useIsDirty([typed, search, JSON.stringify(amounts), note, JSON.stringify(chosen)]);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="stack"
        aria-label={t('distribution.label')}
        onSubmit={(e) => {
          e.preventDefault();
          if (filled.length > 0 && !link.isPending) link.mutate();
        }}
      >
        <p style={{ margin: 0 }}>
          <Trans ns="refunds" i18nKey="distribution.intro" values={{ unidentified }} components={{ strong: <strong /> }} />
        </p>
        <div className="form-row">
          <TextField label={t('distribution.searchLabel')} value={typed} onChange={setTyped} maxLength={100} />
          <div className="field">
            <Button variant="secondary" onClick={() => setSearch(typed.trim())}>
              {t('distribution.search')}
            </Button>
          </div>
        </div>

        <ErrorAlert error={candidates.error} />
        {candidates.isLoading && <Loading />}
        {candidates.data && rows.length === 0 && <p className="small muted">{t('distribution.noCandidates')}</p>}

        <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {rows.map((item) => {
            const money = (v: string) => formatMoney(v, item.currency, locale);
            const plan = item.installment ? planOf(item) : [];
            return (
              <li key={item.transactionId} className="form-row">
                <div>
                  <strong>{item.description}</strong>
                  <div className="small muted">
                    {t('distribution.candidateFigures', {
                      date: formatDate(item.date, locale),
                      gross: money(item.gross),
                      eligible: money(item.eligible),
                    })}
                  </div>
                  {item.reasons.length > 0 && (
                    <div className="small muted">{t('distribution.suggestedBy', { reasons: item.reasons.join(', ') })}</div>
                  )}
                </div>
                <MoneyField
                  currency={item.currency}
                  prefilled={amountFieldText(item.eligible, item.currency)}
                  label={t('distribution.amountFor', { description: item.description })}
                  value={amounts[item.transactionId] ?? ''}
                  onChange={(v) => setAmount(item, v)}
                />
                <div className="row">
                  <Button
                    variant="secondary"
                    aria-label={t('distribution.fillEligibleFor', { description: item.description })}
                    onClick={() => setAmount(item, amountFieldText(item.eligible, item.currency))}
                  >
                    {t('distribution.fillEligible')}
                  </Button>
                  {plan.length > 1 && plan[0]!.transactionId === item.transactionId && (
                    <Button variant="secondary" onClick={() => plan.forEach((p) => setAmount(p, amountFieldText(p.eligible, p.currency)))}>
                      {t('distribution.fillInstallments', { total: plan.length })}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {candidates.data?.truncated && <p className="small muted">{t('distribution.moreExpenses')}</p>}

        <TextField label={t('distribution.note')} value={note} onChange={setNote} maxLength={500} />
        <ErrorAlert error={link.error} />
        <div className="row">
          <Button type="submit" busy={link.isPending} disabled={filled.length === 0}>
            {t('distribution.associate')} {filled.length > 0 ? `(${filled.length})` : ''}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('distribution.cancel')}
          </Button>
        </div>
      </form>
    </>
  );
}
