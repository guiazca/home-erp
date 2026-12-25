import { useRef, useState, type ReactNode } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Category, type Me } from '../../../lib/api';
import { PersonSelect, personName, usePeople } from '../../../lib/people';
import {
  MEAL_BENEFIT,
  newIdempotencyKey,
  type BenefitCard,
  type BenefitMovement,
  type BenefitMovementPage,
  type BenefitOverview,
  type TopUpMatchesData,
  type TopUpSuggestion,
} from '../../../lib/benefits';
import { amountFieldText, amountRule, compareDecimal, toApiDecimal } from '../../../lib/amount';
import { KIND_LABELS, formatDate, formatMoney, isNegative, todayIso } from '../../../lib/format';
import { StatusBadge } from '../../../lib/StatusBadge';
import { BenefitImport } from './BenefitImport';
import { BenefitReport } from './BenefitReport';
import {
  Button,
  ConfirmDialog,
  DecimalInput,
  ErrorAlert,
  StaleDataAlert,
  UnsavedChangesGuard,
  useFocusOnOpen,
  useIsDirty,
} from '../../../ui';
import { canWrite } from '../../../lib/permissions';

/**
 * Cartões alimentação/refeição (ADR-0017). Saldo próprio, separado do dinheiro
 * no banco. Todos os valores vêm calculados pela API; este ecrã só apresenta.
 */

type Action = { type: 'topUp' | 'purchase' | 'edit' | 'import' } | { type: 'reverse'; movement: BenefitMovement } | null;

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      'benefit-cards',
      'benefit-movements',
      'benefit-reversible',
      'benefit-top-up-matches',
      'benefit-report',
      'accounts',
      'dashboard',
      'transactions',
      'categories',
      'calendar',
      'budget',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

function Form({
  title,
  hint,
  submit,
  pending,
  error,
  onSubmit,
  onCancel,
  dirty = false,
  children,
}: {
  title: string;
  hint?: string;
  submit: string;
  pending: boolean;
  error: unknown;
  onSubmit: () => void;
  onCancel: () => void;
  /** Unsaved input: asks before the user leaves the page (UI-022). */
  dirty?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('benefits');
  // Every card form is opened from a button of the page: the focus moves to its title, and back on close.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {hint && (
          <p className="small muted" style={{ marginTop: 0 }}>
            {hint}
          </p>
        )}
        <ErrorAlert error={error} />
        <div className="form-row">{children}</div>
        <div className="row">
          <Button type="submit" busy={pending} busyLabel={t('saving')}>
            {submit}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('cancel')}
          </Button>
        </div>
      </form>
    </>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function MoneyInput({
  id,
  value,
  onChange,
  currency,
  signed,
  prefilled,
  required = true,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  currency: string;
  signed?: boolean;
  prefilled?: string;
  required?: boolean;
}) {
  return (
    <DecimalInput
      id={id}
      value={value}
      onChange={onChange}
      rule={amountRule(currency, signed)}
      prefilled={prefilled}
      placeholder="0,00"
      required={required}
    />
  );
}

export function BenefitCardsPage({ me }: { me: Me }) {
  const { t } = useTranslation('benefits');
  const locale = me.household.locale;
  const writable = canWrite(me);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<Action>(null);
  /** View filter only: everyone in the household can see every card. */
  const [personId, setPersonId] = useState('');

  const overview = useQuery<BenefitOverview>({
    queryKey: ['benefit-cards', personId],
    queryFn: () => api.get<BenefitOverview>(`/finance/benefit-cards${personId ? `?holderPersonId=${personId}` : ''}`),
  });
  const people = usePeople();

  const cards = overview.data?.cards ?? [];
  const selected = cards.find((c) => c.id === selectedId) ?? null;
  const holderName = (id: string | null) => personName(people.data, id);
  const money = (value: string, currency: string) => formatMoney(value, currency, locale);

  if (overview.isLoading) return <div className="empty">{t('loading')}</div>;
  if (overview.isError) return <ErrorAlert error={overview.error} />;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {writable && (
          <Button variant={creating ? 'secondary' : 'primary'} onClick={() => setCreating(!creating)} aria-expanded={creating}>
            {t('newCard')}
          </Button>
        )}
      </div>

      <div className="form-row">
        <PersonSelect
          label={t('list.viewCardsOf')}
          value={personId}
          onChange={(v) => {
            setPersonId(v);
            setSelectedId(null);
          }}
          emptyLabel={t('list.allFamily')}
        />
      </div>

      {writable && creating && <CardForm me={me} onDone={() => setCreating(false)} />}

      {cards.length === 0 ? (
        <div className="card empty">
          <p>{personId ? t('list.emptyPerson') : t('list.empty')}</p>
          <p className="small">{t('list.emptyHint')}</p>
        </div>
      ) : (
        <div className="stack">
          <section className="grid grid--stats">
            {overview.data!.totalsByCurrency.map((total) => (
              <div className="card" key={total.currency}>
                <div className="stat__label">{t('list.totalLabel', { currency: total.currency })}</div>
                <div className="stat__value">{money(total.balance, total.currency)}</div>
                <div className="stat__hint">{t('list.totalHint')}</div>
              </div>
            ))}
          </section>

          <section className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('list.card')}</th>
                  {/* O saldo vem logo a seguir ao nome: visível sem scroll no telemóvel. */}
                  <th className="num">{t('list.balance')}</th>
                  <th>{t('list.holder')}</th>
                  <th className="num">{t('list.toppedUpMonth')}</th>
                  <th className="num">{t('list.spentMonth')}</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((card) => (
                  <tr key={card.id} className={card.status !== 'ACTIVE' ? 'row--archived' : undefined}>
                    <td>
                      <Button
                        variant="secondary"
                        aria-pressed={card.id === selectedId}
                        onClick={() => {
                          setSelectedId(card.id === selectedId ? null : card.id);
                          setAction(null);
                        }}
                      >
                        {card.name}
                        {card.lastFour ? ` •••• ${card.lastFour}` : ''}
                      </Button>{' '}
                      <StatusBadge status={card.status} masculine />
                      {card.issuerName && <div className="small muted">{card.issuerName}</div>}
                    </td>
                    <td className={`num ${isNegative(card.balance) ? 'negative' : ''}`}>
                      <strong>{money(card.balance, card.currency)}</strong>
                      {isNegative(card.balance) && <div className="small">{t('list.negativeBalance')}</div>}
                      {card.validity.scheduled.map((s) => (
                        <div
                          key={s.validUntil}
                          className={`small ${card.validity.expiringSoon.some((e) => e.validUntil === s.validUntil) ? 'negative' : 'muted'}`}
                        >
                          {t('list.validUntil', { amount: money(s.amount, card.currency), date: formatDate(s.validUntil) })}
                        </div>
                      ))}
                      {card.validity.expired !== '0' && (
                        <div className="small negative">{t('list.expired', { amount: money(card.validity.expired, card.currency) })}</div>
                      )}
                    </td>
                    <td className="muted">{holderName(card.holderPersonId)}</td>
                    <td className="num">
                      {money(card.month.topUps, card.currency)}
                      {card.expectedTopUp && (
                        <div className="small muted">
                          {t('list.expected', { amount: money(card.expectedTopUp.amount, card.currency) })}
                          {card.expectedTopUp.day ? t('list.expectedDay', { day: card.expectedTopUp.day }) : ''}
                        </div>
                      )}
                    </td>
                    <td className="num">{money(card.month.spent, card.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {selected && <CardDetail key={selected.id} me={me} card={selected} action={action} setAction={setAction} writable={writable} />}

          <BenefitReport me={me} personId={personId} />

          {overview.data!.monthByCategory.length > 0 && (
            <section className="card table-wrap">
              <h2>{t('list.byCategory')}</h2>
              <table>
                <tbody>
                  {overview.data!.monthByCategory.map((c) => (
                    <tr key={`${c.categoryId}-${c.currency}`}>
                      <td>{c.name}</td>
                      <td className="num">{money(c.amount, c.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Carregamento previsto para a API. Zero significa «sem carregamento previsto»:
 * a API recusa 0, por isso não se envia.
 */
function positiveOrNull(text: string, rule: Parameters<typeof toApiDecimal>[1], prefilled?: string): string | null {
  if (!text) return null;
  const value = toApiDecimal(text, rule, prefilled);
  return /[1-9]/.test(value) ? value : null;
}

/** Create (no `card`) or edit a card. Currency never changes after creation. */
function CardForm({ me, card, onDone }: { me: Me; card?: BenefitCard; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const refresh = useRefresh();
  const [name, setName] = useState(card?.name ?? '');
  const [issuerName, setIssuer] = useState(card?.issuerName ?? '');
  const [lastFour, setLastFour] = useState(card?.lastFour ?? '');
  const [holder, setHolder] = useState(card?.holderPersonId ?? '');
  const [currency, setCurrency] = useState(card?.currency ?? me.preferences?.currency ?? me.household.baseCurrency);
  const [country, setCountry] = useState(card?.country ?? 'PT');
  const [storedOpening] = useState(() => (card ? amountFieldText(card.openingBalance, card.currency) : ''));
  const [openingBalance, setOpening] = useState(card ? storedOpening : '0');
  const [storedExpected] = useState(() => (card ? amountFieldText(card.expectedTopUp?.amount, card.currency) : ''));
  const [expected, setExpected] = useState(storedExpected);
  const [expectedDay, setExpectedDay] = useState(card?.expectedTopUp?.day?.toString() ?? '');
  const [validityDays, setValidityDays] = useState(card ? String(card.validityAlertDays) : '');
  const canEditOpening = !card || !card.hasMovements;

  const save = useMutation({
    mutationFn: () => {
      const day = expectedDay ? Number.parseInt(expectedDay, 10) : null;
      if (card) {
        return api.patch(`/finance/benefit-cards/${card.id}`, {
          name,
          issuerName: issuerName.trim() || null,
          lastFour: lastFour || null,
          holderPersonId: holder || null,
          expectedTopUpAmount: positiveOrNull(expected, amountRule(card.currency), storedExpected),
          expectedTopUpDay: day,
          // Empty restores the default window (30 days).
          validityAlertDays: validityDays === '' ? null : Number.parseInt(validityDays, 10),
          // Sent only when changed: what is stored is never rewritten by saving something else.
          ...(canEditOpening && openingBalance !== storedOpening
            ? { openingBalance: toApiDecimal(openingBalance, amountRule(card.currency, true)) }
            : {}),
        });
      }
      return api.post('/finance/benefit-cards', {
        name,
        currency: currency.toUpperCase(),
        country: country || undefined,
        issuerName: issuerName.trim() || undefined,
        lastFour: lastFour || undefined,
        holderPersonId: holder || undefined,
        openingBalance: toApiDecimal(openingBalance, amountRule(currency)),
        openingBalanceDate: todayIso(),
        expectedTopUpAmount: positiveOrNull(expected, amountRule(currency)) ?? undefined,
        expectedTopUpDay: day ?? undefined,
        validityAlertDays: validityDays === '' ? undefined : Number.parseInt(validityDays, 10),
      });
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const dirty = useIsDirty([name, issuerName, lastFour, holder, currency, country, openingBalance, expected, expectedDay, validityDays]);
  return (
    <Form
      dirty={dirty}
      title={card ? t('cardForm.editTitle') : t('cardForm.createTitle')}
      hint={t('cardForm.hint')}
      submit={card ? t('cardForm.save') : t('cardForm.create')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="bc-name" label={t('cardForm.name')}>
        <input id="bc-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
      </Field>
      <Field id="bc-issuer" label={t('cardForm.issuer')}>
        <input id="bc-issuer" value={issuerName} onChange={(e) => setIssuer(e.target.value)} maxLength={100} />
      </Field>
      <Field id="bc-last4" label={t('cardForm.lastFour')}>
        <input
          id="bc-last4"
          value={lastFour}
          onChange={(e) => setLastFour(e.target.value)}
          inputMode="numeric"
          pattern="\d{4}"
          maxLength={4}
          placeholder={t('cardForm.optional')}
        />
      </Field>
      <PersonSelect label={t('cardForm.holder')} value={holder} onChange={setHolder} />
      {!card && (
        <>
          <Field id="bc-currency" label={t('cardForm.currency')}>
            <input
              id="bc-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              required
              pattern="[A-Za-z]{3}"
              maxLength={3}
            />
          </Field>
          <Field id="bc-country" label={t('cardForm.country')}>
            <input id="bc-country" value={country} onChange={(e) => setCountry(e.target.value)} pattern="[A-Za-z]{2}" maxLength={2} />
          </Field>
        </>
      )}
      {canEditOpening && (
        <Field id="bc-opening" label={t('cardForm.opening')}>
          <MoneyInput
            id="bc-opening"
            value={openingBalance}
            onChange={setOpening}
            currency={card?.currency ?? currency}
            signed={Boolean(card)}
            prefilled={card ? storedOpening : undefined}
          />
        </Field>
      )}
      <Field id="bc-expected" label={t('cardForm.expected')}>
        <MoneyInput
          id="bc-expected"
          value={expected}
          onChange={setExpected}
          currency={card?.currency ?? currency}
          prefilled={card ? storedExpected : undefined}
          required={false}
        />
      </Field>
      <Field id="bc-day" label={t('cardForm.expectedDay')}>
        <input id="bc-day" type="number" min={1} max={31} value={expectedDay} onChange={(e) => setExpectedDay(e.target.value)} />
      </Field>
      <Field id="bc-validity-days" label={t('cardForm.validityDays')}>
        <input
          id="bc-validity-days"
          type="number"
          min={0}
          max={365}
          step={1}
          placeholder="30"
          value={validityDays}
          onChange={(e) => setValidityDays(e.target.value)}
        />
      </Field>
    </Form>
  );
}

function CardDetail({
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
  const refresh = useRefresh();
  const active = card.status === 'ACTIVE';
  const history = useInfiniteQuery({
    queryKey: ['benefit-movements', card.id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<BenefitMovementPage>(`/finance/benefit-cards/${card.id}/movements?limit=${MOVEMENTS_PAGE}${cursorQuery(pageParam)}`),
    getNextPageParam: (last) => last.nextCursor,
  });
  const movements = history.data?.pages.flatMap((p) => p.movements) ?? [];
  // The import needs every purchase that can still be reversed, not just the first page.
  const reversible = useQuery<{ movements: BenefitMovement[] }>({
    queryKey: ['benefit-reversible', card.id],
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
        {writable && action?.type === 'purchase' && <PurchaseForm card={card} onDone={close} />}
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
                const reversible = !cancelled && m.reversibleAmount !== '0.000000';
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
                        {m.otherPayments.map((o) => ` · + ${formatMoney(o.amount, card.currency, locale)} de ${o.accountName}`)}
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

const KIND_HINT: Record<TopUpSuggestion['kind'], string> = {
  SAME_LOAD_AS_TRANSFER: 'topUpSources.sameLoad',
  POSSIBLE_BANK_SOURCE: 'topUpSources.possibleSource',
};

/**
 * Bank movements that may have funded a top-up, with the person's decision (issue #288).
 * Confirming or rejecting records a choice only: balances and transactions do not change.
 */
function TopUpSources({ card, locale, writable }: { card: BenefitCard; locale: string; writable: boolean }) {
  const { t } = useTranslation('benefits');
  const refresh = useRefresh();
  const matches = useQuery<TopUpMatchesData>({
    queryKey: ['benefit-top-up-matches', card.id],
    queryFn: () => api.get<TopUpMatchesData>(`/finance/benefit-cards/${card.id}/top-up-matches`),
  });
  const decide = useMutation({
    mutationFn: (v: { topUpId: string; bankTransactionId: string; decision: 'CONFIRMED' | 'REJECTED' }) =>
      api.post(`/finance/benefit-cards/${card.id}/top-up-links`, v),
    onSuccess: refresh,
  });

  if (matches.isLoading) return null;
  if (matches.isError) return <ErrorAlert error={matches.error} />;
  const withSuggestions = matches.data!.matches.filter((m) => m.suggestions.length > 0);
  if (withSuggestions.length === 0) return null;

  return (
    <section className="card" aria-label={t('topUpSources.title')} style={{ marginTop: 'var(--space-3)' }}>
      <h3 style={{ marginTop: 0 }}>{t('topUpSources.title')}</h3>
      <p className="small muted">{t('topUpSources.hint')}</p>
      {decide.isError && <ErrorAlert error={decide.error} />}
      {withSuggestions.map((m) => {
        const topUp = m.topUp;
        return (
          <div key={m.topUpId} style={{ marginTop: 'var(--space-2)' }}>
            <strong>
              {topUp
                ? t('topUpSources.topUp', {
                    amount: formatMoney(topUp.amount, card.currency, locale),
                    date: formatDate(topUp.date, locale),
                  })
                : t('topUpSources.title')}
            </strong>
            {m.suggestions.map((s) => {
              const confirmed = s.decision === 'CONFIRMED';
              const rejected = s.decision === 'REJECTED';
              return (
                <div key={s.transactionId} className="small" style={{ marginTop: 'var(--space-1)' }}>
                  {t('topUpSources.bank', {
                    date: s.date ? formatDate(s.date, locale) : '',
                    description: s.description ?? '',
                  })}{' '}
                  {confirmed && <span className="badge badge--positive">{t('topUpSources.confirmed')}</span>}
                  {rejected && <span className="badge badge--neutral">{t('topUpSources.rejected')}</span>}
                  <div className="muted">{t(KIND_HINT[s.kind])}</div>
                  {writable && (
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      {!confirmed && (
                        <Button
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ topUpId: m.topUpId, bankTransactionId: s.transactionId, decision: 'CONFIRMED' })}
                        >
                          {t('topUpSources.confirm')}
                        </Button>
                      )}
                      {!rejected && (
                        <Button
                          variant="secondary"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ topUpId: m.topUpId, bankTransactionId: s.transactionId, decision: 'REJECTED' })}
                        >
                          {t('topUpSources.reject')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}

/** One idempotency key per opened form: retrying the same form never duplicates. */
function useMovement(path: string, body: () => object, onDone: () => void) {
  const refresh = useRefresh();
  const [idempotencyKey] = useState(newIdempotencyKey);
  return useMutation({
    mutationFn: () => api.post(path, { ...body(), idempotencyKey }),
    onSuccess: () => {
      refresh();
      onDone();
    },
  });
}

function TopUpForm({ card, onDone }: { card: BenefitCard; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const save = useMovement(
    `/finance/benefit-cards/${card.id}/top-ups`,
    () => ({
      amount: toApiDecimal(amount, amountRule(card.currency)),
      date,
      description: description.trim() || undefined,
      validUntil: validUntil || undefined,
    }),
    onDone,
  );
  const dirty = useIsDirty([amount, date, description, validUntil]);
  return (
    <Form
      dirty={dirty}
      title={t('topUp.title')}
      hint={t('topUp.hint')}
      submit={t('topUp.submit')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="tu-amount" label={t('topUp.amount', { currency: card.currency })}>
        <MoneyInput id="tu-amount" value={amount} onChange={setAmount} currency={card.currency} />
      </Field>
      <Field id="tu-date" label={t('topUp.date')}>
        <input id="tu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      <Field id="tu-desc" label={t('topUp.description')}>
        <input
          id="tu-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={200}
          placeholder={t('topUp.optional')}
        />
      </Field>
      <Field id="tu-valid" label={t('topUp.validUntil')}>
        <input id="tu-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        <p className="small muted">{t('topUp.validUntilHint')}</p>
      </Field>
    </Form>
  );
}

function PurchaseForm({ card, onDone }: { card: BenefitCard; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [mixed, setMixed] = useState(false);
  const [otherAccountId, setOtherAccount] = useState('');
  const [otherAmount, setOtherAmount] = useState('');

  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/finance/categories/flat') });
  const accounts = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/finance/accounts') });
  const expenseCategories = (categories.data ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);
  const otherAccounts = (accounts.data ?? []).filter(
    (a) => a.kind === 'ASSET' && a.type !== MEAL_BENEFIT && a.status === 'ACTIVE' && a.currency === card.currency,
  );

  const save = useMovement(
    `/finance/benefit-cards/${card.id}/purchases`,
    () => ({
      amount: toApiDecimal(amount, amountRule(card.currency)),
      date,
      description,
      categoryId,
      otherPayment: mixed ? { accountId: otherAccountId, amount: toApiDecimal(otherAmount, amountRule(card.currency)) } : undefined,
    }),
    onDone,
  );

  const dirty = useIsDirty([amount, date, description, categoryId, mixed, otherAccountId, otherAmount]);

  // Checked here, not by the browser: a `required` select blocks the submit with
  // a tooltip only, and the user never sees why nothing was saved.
  const [categoryMissing, setCategoryMissing] = useState(false);
  const [confirmOverdraw, setConfirmOverdraw] = useState(false);
  const submit = () => {
    if (!categoryId) {
      setCategoryMissing(true);
      return;
    }
    setCategoryMissing(false);
    // The card's balance is restricted value: a purchase above it is accepted by the
    // server (ADR-0017), but the person must say so first.
    if (wouldOverdraw(card, amount, mixed ? otherAmount : '')) {
      setConfirmOverdraw(true);
      return;
    }
    save.mutate();
  };

  return (
    <>
      <Form
        dirty={dirty}
        title={t('purchase.title')}
        hint={t('purchase.hint')}
        submit={t('purchase.submit')}
        pending={save.isPending}
        error={save.error}
        onSubmit={submit}
        onCancel={onDone}
      >
        <Field id="pu-amount" label={t('purchase.total', { currency: card.currency })}>
          <MoneyInput id="pu-amount" value={amount} onChange={setAmount} currency={card.currency} />
        </Field>
        <Field id="pu-desc" label={t('purchase.description')}>
          <input id="pu-desc" value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={200} />
        </Field>
        {categories.data && categories.isError && <StaleDataAlert />}
        <Field id="pu-cat" label={t('purchase.category')}>
          <select
            id="pu-cat"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setCategoryMissing(false);
            }}
            aria-invalid={categoryMissing || undefined}
          >
            <option value="">{t('purchase.choose')}</option>
            {expenseCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
          {categoryMissing && (
            <p className="small negative" role="alert">
              {t('purchase.categoryMissing')}
            </p>
          )}
        </Field>
        <Field id="pu-date" label={t('purchase.date')}>
          <input id="pu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field id="pu-mixed" label={t('purchase.mixed')}>
          <label className="row">
            <input id="pu-mixed" type="checkbox" style={{ width: 'auto' }} checked={mixed} onChange={(e) => setMixed(e.target.checked)} />
            {t('purchase.mixedLabel')}
          </label>
        </Field>
        {mixed && (
          <>
            {accounts.data && accounts.isError && <StaleDataAlert />}
            <Field id="pu-other-acc" label={t('purchase.otherAccount')}>
              <select id="pu-other-acc" value={otherAccountId} onChange={(e) => setOtherAccount(e.target.value)} required>
                <option value="">{t('purchase.choose')}</option>
                {otherAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="pu-other-amount" label={t('purchase.otherAmount')}>
              <MoneyInput id="pu-other-amount" value={otherAmount} onChange={setOtherAmount} currency={card.currency} />
            </Field>
          </>
        )}
      </Form>
      {/* Outside the purchase form: a dialog's own <form> must not be nested in it. */}
      {confirmOverdraw && (
        <ConfirmDialog
          title={t('purchase.overdrawTitle')}
          confirmLabel={t('purchase.overdrawConfirm')}
          danger
          onCancel={() => setConfirmOverdraw(false)}
          onConfirm={() => {
            setConfirmOverdraw(false);
            save.mutate();
          }}
        >
          <p>
            {t('purchase.overdrawBody', {
              balance: formatMoney(card.balance, card.currency),
              after: formatMoney(overdrawnBalance(card, amount, mixed ? otherAmount : ''), card.currency),
            })}
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** The card's share of a purchase: the total, minus what another means of payment covers. */
function cardShare(amount: string, otherAmount: string, currency: string): string | null {
  try {
    const total = toApiDecimal(amount, amountRule(currency));
    const other = otherAmount.trim() ? toApiDecimal(otherAmount, amountRule(currency)) : '0';
    if (compareDecimal(other, total) > 0) return '0';
    return subtractDecimal(total, other);
  } catch {
    return null;
  }
}

/** Exact subtraction on decimal strings (no `number`), two to twelve places. */
function subtractDecimal(a: string, b: string): string {
  const scale = 12;
  const scaled = (t: string) => {
    const neg = t.startsWith('-');
    const [w = '0', f = ''] = t.replace(/^-/, '').split('.');
    const v = BigInt((w || '0') + (f + '0'.repeat(scale)).slice(0, scale));
    return neg ? -v : v;
  };
  const diff = scaled(a) - scaled(b);
  const abs = diff < 0n ? -diff : diff;
  const digits = abs.toString().padStart(scale + 1, '0');
  const text = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, '');
  return diff < 0n ? `-${text}` : text || '0';
}

/** True when the card's share of the purchase is more than its balance. */
function wouldOverdraw(card: BenefitCard, amount: string, otherAmount: string): boolean {
  const share = cardShare(amount, otherAmount, card.currency);
  return share !== null && compareDecimal(share, card.balance) > 0;
}

function overdrawnBalance(card: BenefitCard, amount: string, otherAmount: string): string {
  const share = cardShare(amount, otherAmount, card.currency) ?? '0';
  return subtractDecimal(card.balance, share);
}

function ReversalForm({ card, purchase, onDone }: { card: BenefitCard; purchase: BenefitMovement; onDone: () => void }) {
  const { t } = useTranslation('benefits');
  const [amount, setAmount] = useState('');
  // Written as the field takes it. Typed exactly, a historical sub-cent residue
  // can be reversed to the last unit, as the API allows.
  const remaining = amountFieldText(purchase.reversibleAmount, card.currency);
  const [date, setDate] = useState(todayIso());
  const save = useMovement(
    `/finance/benefit-cards/${card.id}/purchases/${purchase.transactionId}/reversals`,
    () => ({ amount: toApiDecimal(amount, amountRule(card.currency), remaining), date }),
    onDone,
  );
  const dirty = useIsDirty([amount, date]);
  return (
    <Form
      dirty={dirty}
      title={t('reversal.title', { description: purchase.description })}
      hint={t('reversal.hint', { max: remaining, currency: card.currency })}
      submit={t('reversal.submit')}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="rv-amount" label={t('reversal.amount', { currency: card.currency })}>
        <MoneyInput id="rv-amount" value={amount} onChange={setAmount} currency={card.currency} prefilled={remaining} />
      </Field>
      <Field id="rv-date" label={t('reversal.date')}>
        <input id="rv-date" type="date" value={date} min={purchase.date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
    </Form>
  );
}
