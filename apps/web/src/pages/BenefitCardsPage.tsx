import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Account, type Category, type Me } from '../lib/api';
import { PersonSelect, personName, usePeople } from '../lib/people';
import {
  MEAL_BENEFIT,
  newIdempotencyKey,
  type BenefitCard,
  type BenefitMovement,
  type BenefitOverview,
} from '../lib/benefits';
import { amountFieldText, amountRule, compareDecimal, toApiDecimal } from '../lib/amount';
import { KIND_LABELS, formatDate, formatMoney, isNegative, todayIso } from '../lib/format';
import { StatusBadge } from '../lib/StatusBadge';
import { BenefitImport } from './BenefitImport';
import { BenefitReport } from './BenefitReport';
import { ConfirmDialog, DecimalInput, ErrorAlert, StaleDataAlert, UnsavedChangesGuard, useIsDirty } from '../ui';
import { canWrite } from '../lib/permissions';

/**
 * Cartões alimentação/refeição (ADR-0017). Saldo próprio, separado do dinheiro
 * no banco. Todos os valores vêm calculados pela API; este ecrã só apresenta.
 */

type Action =
  | { type: 'topUp' | 'purchase' | 'edit' | 'import' }
  | { type: 'reverse'; movement: BenefitMovement }
  | null;

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ['benefit-cards', 'benefit-movements', 'benefit-report', 'accounts', 'dashboard', 'transactions', 'categories', 'calendar']) {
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
      <h2>{title}</h2>
      {hint && (
        <p className="small muted" style={{ marginTop: 0 }}>
          {hint}
        </p>
      )}
      <ErrorAlert error={error} />
      <div className="form-row">{children}</div>
      <div className="row">
        <button type="submit" disabled={pending}>
          {pending ? 'A guardar…' : submit}
        </button>
        <button type="button" className="secondary" onClick={onCancel}>
          Cancelar
        </button>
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
    <DecimalInput id={id} value={value} onChange={onChange} rule={amountRule(currency, signed)} prefilled={prefilled} placeholder="0,00" required={required} />
  );
}

export function BenefitCardsPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const writable = canWrite(me);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<Action>(null);
  /** View filter only: everyone in the household can see every card. */
  const [personId, setPersonId] = useState('');

  const overview = useQuery<BenefitOverview>({
    queryKey: ['benefit-cards', personId],
    queryFn: () => api.get<BenefitOverview>(`/benefit-cards${personId ? `?holderPersonId=${personId}` : ''}`),
  });
  const people = usePeople();

  const cards = overview.data?.cards ?? [];
  const selected = cards.find((c) => c.id === selectedId) ?? null;
  const holderName = (id: string | null) => personName(people.data, id);
  const money = (value: string, currency: string) => formatMoney(value, currency, locale);

  if (overview.isLoading) return <div className="empty">A carregar…</div>;
  if (overview.isError) return <ErrorAlert error={overview.error} />;

  return (
    <>
      <div className="page-header">
        <h1>Cartões alimentação</h1>
        {writable && (
          <button onClick={() => setCreating(!creating)} aria-expanded={creating}>
            Novo cartão
          </button>
        )}
      </div>

      <div className="form-row">
        <PersonSelect label="Ver cartões de" value={personId} onChange={(v) => { setPersonId(v); setSelectedId(null); }} emptyLabel="Toda a família" />
      </div>

      {writable && creating && <CardForm me={me} onDone={() => setCreating(false)} />}

      {cards.length === 0 ? (
        <div className="card empty">
          <p>{personId ? 'Esta pessoa não tem cartões.' : 'Ainda não há cartões alimentação.'}</p>
          <p className="small">Crie um para registar carregamentos e compras.</p>
        </div>
      ) : (
        <div className="stack">
          <section className="grid grid--stats">
            {overview.data!.totalsByCurrency.map((t) => (
              <div className="card" key={t.currency}>
                <div className="stat__label">Total em benefícios {t.currency}</div>
                <div className="stat__value">{money(t.balance, t.currency)}</div>
                <div className="stat__hint">Separado do dinheiro no banco</div>
              </div>
            ))}
          </section>

          <section className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cartão</th>
                  {/* O saldo vem logo a seguir ao nome: visível sem scroll no telemóvel. */}
                  <th className="num">Saldo</th>
                  <th>Titular</th>
                  <th className="num">Carregado no mês</th>
                  <th className="num">Gasto no mês</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((card) => (
                  <tr key={card.id} className={card.status !== 'ACTIVE' ? 'row--archived' : undefined}>
                    <td>
                      <button
                        className="secondary"
                        aria-pressed={card.id === selectedId}
                        onClick={() => {
                          setSelectedId(card.id === selectedId ? null : card.id);
                          setAction(null);
                        }}
                      >
                        {card.name}
                        {card.lastFour ? ` •••• ${card.lastFour}` : ''}
                      </button>{' '}
                      <StatusBadge status={card.status} masculine />
                      {card.issuerName && <div className="small muted">{card.issuerName}</div>}
                    </td>
                    <td className={`num ${isNegative(card.balance) ? 'negative' : ''}`}>
                      <strong>{money(card.balance, card.currency)}</strong>
                      {isNegative(card.balance) && <div className="small">Saldo negativo: verifique os movimentos</div>}
                      {card.validity.scheduled.map((s) => (
                        <div
                          key={s.validUntil}
                          className={`small ${card.validity.expiringSoon.some((e) => e.validUntil === s.validUntil) ? 'negative' : 'muted'}`}
                        >
                          {money(s.amount, card.currency)} válidos até {formatDate(s.validUntil)}
                        </div>
                      ))}
                      {card.validity.expired !== '0' && (
                        <div className="small negative">Expirado: {money(card.validity.expired, card.currency)}</div>
                      )}
                    </td>
                    <td className="muted">{holderName(card.holderPersonId)}</td>
                    <td className="num">
                      {money(card.month.topUps, card.currency)}
                      {card.expectedTopUp && (
                        <div className="small muted">
                          previsto {money(card.expectedTopUp.amount, card.currency)}
                          {card.expectedTopUp.day ? ` (dia ${card.expectedTopUp.day})` : ''}
                        </div>
                      )}
                    </td>
                    <td className="num">{money(card.month.spent, card.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {selected && (
            <CardDetail key={selected.id} me={me} card={selected} action={action} setAction={setAction} writable={writable} />
          )}

          <BenefitReport me={me} personId={personId} />

          {overview.data!.monthByCategory.length > 0 && (
            <section className="card table-wrap">
              <h2>Pago com benefícios este mês, por categoria</h2>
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
function positiveOrNull(
  text: string,
  rule: Parameters<typeof toApiDecimal>[1],
  prefilled?: string,
): string | null {
  if (!text) return null;
  const value = toApiDecimal(text, rule, prefilled);
  return /[1-9]/.test(value) ? value : null;
}

/** Create (no `card`) or edit a card. Currency never changes after creation. */
function CardForm({ me, card, onDone }: { me: Me; card?: BenefitCard; onDone: () => void }) {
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
        return api.patch(`/benefit-cards/${card.id}`, {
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
      return api.post('/benefit-cards', {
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
    <Form dirty={dirty}
      title={card ? 'Editar cartão' : 'Novo cartão alimentação'}
      hint="Nunca introduza o número completo, o PIN ou palavras-passe do cartão."
      submit={card ? 'Guardar' : 'Criar cartão'}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="bc-name" label="Nome">
        <input id="bc-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
      </Field>
      <Field id="bc-issuer" label="Emissor">
        <input id="bc-issuer" value={issuerName} onChange={(e) => setIssuer(e.target.value)} maxLength={100} />
      </Field>
      <Field id="bc-last4" label="Últimos 4 dígitos">
        <input id="bc-last4" value={lastFour} onChange={(e) => setLastFour(e.target.value)} inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder="Opcional" />
      </Field>
      <PersonSelect label="Titular" value={holder} onChange={setHolder} />
      {!card && (
        <>
          <Field id="bc-currency" label="Moeda">
            <input id="bc-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} required pattern="[A-Za-z]{3}" maxLength={3} />
          </Field>
          <Field id="bc-country" label="País">
            <input id="bc-country" value={country} onChange={(e) => setCountry(e.target.value)} pattern="[A-Za-z]{2}" maxLength={2} />
          </Field>
        </>
      )}
      {canEditOpening && (
        <Field id="bc-opening" label="Saldo inicial">
          <MoneyInput id="bc-opening" value={openingBalance} onChange={setOpening} currency={card?.currency ?? currency} signed={Boolean(card)} prefilled={card ? storedOpening : undefined} />
        </Field>
      )}
      <Field id="bc-expected" label="Carregamento mensal previsto">
        <MoneyInput id="bc-expected" value={expected} onChange={setExpected} currency={card?.currency ?? currency} prefilled={card ? storedExpected : undefined} required={false} />
      </Field>
      <Field id="bc-day" label="Dia previsto">
        <input id="bc-day" type="number" min={1} max={31} value={expectedDay} onChange={(e) => setExpectedDay(e.target.value)} />
      </Field>
      <Field id="bc-validity-days" label="Avisar antes de expirar (dias)">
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
  const locale = me.household.locale;
  const refresh = useRefresh();
  const active = card.status === 'ACTIVE';
  const history = useQuery<{ movements: BenefitMovement[] }>({
    queryKey: ['benefit-movements', card.id],
    queryFn: () => api.get<{ movements: BenefitMovement[] }>(`/benefit-cards/${card.id}/movements`),
  });
  const toggle = useMutation({
    mutationFn: () => api.post(`/benefit-cards/${card.id}/${active ? 'archive' : 'reactivate'}`),
    onSuccess: refresh,
  });
  const cancel = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.del(`/transactions/${v.id}`, { reason: v.reason }),
    onSuccess: refresh,
  });
  const [confirming, setConfirming] = useState<{ type: 'toggle' } | { type: 'cancel'; movement: BenefitMovement } | null>(null);
  // Only what is drawn is limited: the import still needs the full list to find reversible purchases.
  const [shown, setShown] = useState(MOVEMENTS_STEP);
  const close = () => setAction(null);

  return (
    <section className="card" aria-label={`Detalhe de ${card.name}`}>
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>{card.name}</h2>
        {writable && (
          <div className="row">
            {active && (
              <>
                <button onClick={() => setAction({ type: 'purchase' })}>Registar compra</button>
                <button className="secondary" onClick={() => setAction({ type: 'topUp' })}>
                  Registar carregamento
                </button>
                <button className="secondary" onClick={() => setAction({ type: 'import' })}>
                  Importar extrato
                </button>
              </>
            )}
            <button className="secondary" onClick={() => setAction({ type: 'edit' })}>
              Editar
            </button>
            <button
              className="secondary"
              disabled={toggle.isPending}
              onClick={() => setConfirming({ type: 'toggle' })}
            >
              {active ? 'Arquivar' : 'Reativar'}
            </button>
          </div>
        )}
      </div>
      <ErrorAlert error={toggle.error ?? cancel.error} />
      {confirming?.type === 'toggle' && (
        <ConfirmDialog
          title={active ? `Arquivar «${card.name}»?` : `Reativar «${card.name}»?`}
          confirmLabel={active ? 'Arquivar' : 'Reativar'}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setConfirming(null);
            toggle.mutate();
          }}
        >
          <p>{active ? 'Deixa de aceitar movimentos; o saldo e o histórico mantêm-se.' : 'Volta a aceitar movimentos.'}</p>
        </ConfirmDialog>
      )}
      {confirming?.type === 'cancel' && (
        <ConfirmDialog
          title="Anular este movimento?"
          confirmLabel="Anular movimento"
          danger
          reasonLabel="Motivo"
          onCancel={() => setConfirming(null)}
          onConfirm={(reason) => {
            const id = confirming.movement.transactionId;
            setConfirming(null);
            cancel.mutate({ id, reason });
          }}
        >
          <p>
            «{confirming.movement.description}». Use para um registo feito por engano; fica no histórico como anulado.
          </p>
        </ConfirmDialog>
      )}

      <div style={{ marginTop: 'var(--space-3)' }}>
        {writable && action?.type === 'edit' && <CardForm me={me} card={card} onDone={close} />}
        {writable && action?.type === 'topUp' && <TopUpForm card={card} onDone={close} />}
        {writable && action?.type === 'import' && <BenefitImport me={me} card={card} movements={history.data?.movements ?? []} onClose={close} />}
        {writable && action?.type === 'purchase' && <PurchaseForm card={card} onDone={close} />}
        {writable && action?.type === 'reverse' && (
          <ReversalForm key={action.movement.transactionId} card={card} purchase={action.movement} onDone={close} />
        )}
      </div>

      {history.isLoading ? (
        <p className="empty small">A carregar…</p>
      ) : history.isError ? (
        <ErrorAlert error={history.error} />
      ) : history.data!.movements.length === 0 ? (
        <p className="empty small">Sem movimentos. Saldo inicial: {formatMoney(card.openingBalance, card.currency, locale)}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Movimento</th>
                <th className="num">Valor / saldo</th>
              </tr>
            </thead>
            <tbody>
              {history.data!.movements.slice(0, shown).map((m) => {
                const cancelled = m.status === 'CANCELLED';
                const reversible = !cancelled && m.reversibleAmount !== '0.000000';
                return (
                  <tr key={m.transactionId} className={cancelled ? 'row--archived' : undefined}>
                    <td>
                      {m.description}{' '}
                      <span className="badge badge--neutral">
                        {m.reversalOfId ? 'Estorno' : (KIND_LABELS[m.kind] ?? m.kind)}
                      </span>{' '}
                      {cancelled && <span className="badge badge--warning">Anulado</span>}
                      <div className="small muted">
                        {formatDate(m.date, locale)}
                        {m.kind === 'EXPENSE' && m.category ? ` · ${m.category}` : null}
                        {m.otherPayments.map((o) => ` · + ${formatMoney(o.amount, card.currency, locale)} de ${o.accountName}`)}
                      </div>
                      {!cancelled && active && writable && (
                        <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                          {reversible && (
                            <button className="secondary" onClick={() => setAction({ type: 'reverse', movement: m })}>
                              Estornar
                            </button>
                          )}
                          <button
                            className="secondary"
                            disabled={cancel.isPending}
                            onClick={() => setConfirming({ type: 'cancel', movement: m })}
                          >
                            Anular
                          </button>
                        </div>
                      )}
                    </td>
                    <td className={`num ${isNegative(m.amount) ? 'negative' : 'positive'}`}>
                      {formatMoney(m.amount, card.currency, locale)}
                      {m.balanceAfter && (
                        <div className="small muted">saldo {formatMoney(m.balanceAfter, card.currency, locale)}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {history.data!.movements.length > shown && (
            <div className="row" style={{ justifyContent: 'center', padding: 'var(--space-3)' }}>
              <button className="secondary" onClick={() => setShown(shown + MOVEMENTS_STEP)}>
                Mostrar mais
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const MOVEMENTS_STEP = 50;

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
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const save = useMovement(
    `/benefit-cards/${card.id}/top-ups`,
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
    <Form dirty={dirty}
      title="Carregamento confirmado"
      hint="Aumenta o saldo do cartão. Não conta como receita. Para não contar duas vezes, registe o salário pelo valor depositado no banco, sem o subsídio carregado aqui. Se carregou o cartão com dinheiro seu, use uma transferência em «Transações»."
      submit="Registar carregamento"
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="tu-amount" label={`Valor (${card.currency})`}>
        <MoneyInput id="tu-amount" value={amount} onChange={setAmount} currency={card.currency} />
      </Field>
      <Field id="tu-date" label="Data">
        <input id="tu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      <Field id="tu-desc" label="Descrição">
        <input id="tu-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Opcional" />
      </Field>
      <Field id="tu-valid" label="Válido até (opcional)">
        <input id="tu-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        <p className="small muted">Indique a data só se o emissor a indicar. Sem data, o saldo não tem validade registada.</p>
      </Field>
    </Form>
  );
}

function PurchaseForm({ card, onDone }: { card: BenefitCard; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [mixed, setMixed] = useState(false);
  const [otherAccountId, setOtherAccount] = useState('');
  const [otherAmount, setOtherAmount] = useState('');

  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories/flat') });
  const accounts = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts') });
  const expenseCategories = (categories.data ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);
  const otherAccounts = (accounts.data ?? []).filter(
    (a) => a.kind === 'ASSET' && a.type !== MEAL_BENEFIT && a.status === 'ACTIVE' && a.currency === card.currency,
  );

  const save = useMovement(
    `/benefit-cards/${card.id}/purchases`,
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
    <Form dirty={dirty}
      title="Compra"
      hint="Indique o total da compra. A despesa conta uma única vez, mesmo com dois meios de pagamento."
      submit="Registar compra"
      pending={save.isPending}
      error={save.error}
      onSubmit={submit}
      onCancel={onDone}
    >
      <Field id="pu-amount" label={`Total da compra (${card.currency})`}>
        <MoneyInput id="pu-amount" value={amount} onChange={setAmount} currency={card.currency} />
      </Field>
      <Field id="pu-desc" label="Descrição">
        <input id="pu-desc" value={description} onChange={(e) => setDescription(e.target.value)} required maxLength={200} />
      </Field>
      {categories.data && categories.isError && <StaleDataAlert />}
      <Field id="pu-cat" label="Categoria">
        <select
          id="pu-cat"
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setCategoryMissing(false);
          }}
          aria-invalid={categoryMissing || undefined}
        >
          <option value="">Escolher…</option>
          {expenseCategories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.path}
            </option>
          ))}
        </select>
        {categoryMissing && <p className="small negative" role="alert">Escolha uma categoria para registar a compra.</p>}
      </Field>
      <Field id="pu-date" label="Data">
        <input id="pu-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
      <Field id="pu-mixed" label="Pagamento misto">
        <label className="row">
          <input id="pu-mixed" type="checkbox" style={{ width: 'auto' }} checked={mixed} onChange={(e) => setMixed(e.target.checked)} />
          Parte paga por outro meio
        </label>
      </Field>
      {mixed && (
        <>
          {accounts.data && accounts.isError && <StaleDataAlert />}
          <Field id="pu-other-acc" label="Outro meio">
            <select id="pu-other-acc" value={otherAccountId} onChange={(e) => setOtherAccount(e.target.value)} required>
              <option value="">Escolher…</option>
              {otherAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="pu-other-amount" label="Valor pago por esse meio">
            <MoneyInput id="pu-other-amount" value={otherAmount} onChange={setOtherAmount} currency={card.currency} />
          </Field>
        </>
      )}
      {confirmOverdraw && (
        <ConfirmDialog
          title="Esta compra deixa o saldo negativo"
          confirmLabel="Registar mesmo assim"
          danger
          onCancel={() => setConfirmOverdraw(false)}
          onConfirm={() => {
            setConfirmOverdraw(false);
            save.mutate();
          }}
        >
          <p>
            O saldo deste cartão é {formatMoney(card.balance, card.currency)}. Depois desta compra fica a{' '}
            {formatMoney(overdrawnBalance(card, amount, mixed ? otherAmount : ''), card.currency)}. Confirme só se
            o saldo que tem em mão for mesmo esse.
          </p>
        </ConfirmDialog>
      )}
    </Form>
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
  const [amount, setAmount] = useState('');
  // Written as the field takes it. Typed exactly, a historical sub-cent residue
  // can be reversed to the last unit, as the API allows.
  const remaining = amountFieldText(purchase.reversibleAmount, card.currency);
  const [date, setDate] = useState(todayIso());
  const save = useMovement(
    `/benefit-cards/${card.id}/purchases/${purchase.transactionId}/reversals`,
    () => ({ amount: toApiDecimal(amount, amountRule(card.currency), remaining), date }),
    onDone,
  );
  const dirty = useIsDirty([amount, date]);
  return (
    <Form dirty={dirty}
      title={`Estorno de «${purchase.description}»`}
      hint={`Devolve saldo ao cartão e abate a despesa na mesma categoria, na data do estorno. Máximo: ${remaining} ${card.currency}.`}
      submit="Registar estorno"
      pending={save.isPending}
      error={save.error}
      onSubmit={() => save.mutate()}
      onCancel={onDone}
    >
      <Field id="rv-amount" label={`Valor (${card.currency})`}>
        <MoneyInput id="rv-amount" value={amount} onChange={setAmount} currency={card.currency} prefilled={remaining} />
      </Field>
      <Field id="rv-date" label="Data">
        <input id="rv-date" type="date" value={date} min={purchase.date} onChange={(e) => setDate(e.target.value)} required />
      </Field>
    </Form>
  );
}
