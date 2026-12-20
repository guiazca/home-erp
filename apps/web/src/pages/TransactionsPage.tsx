import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  NetworkError,
  type Account,
  type CardSummary,
  type Category,
  type Me,
  type RuleProposal,
  type Transaction,
} from '../lib/api';
import { KIND_LABELS, formatDate, formatMoney, isNegative, todayIso } from '../lib/format';
import { amountRule, installmentPreview, toApiDecimal } from '../lib/amount';
import { hasValue } from '../lib/refunds';
import { generateIdempotencyKey, translateError } from '../lib/idempotency';
import { RefundPanel } from './RefundPanel';
import { CardPaymentForm } from './CardPaymentForm';
import { canWrite } from '../lib/permissions';
import { ConfirmDialog, DecimalInput, ErrorAlert, QueryState, UnsavedChangesGuard } from '../ui';

type FormMode = 'expense' | 'income' | 'transfer' | 'installment';

/**
 * Divulgação progressiva: os campos comuns aparecem primeiro. Uma despesa
 * simples exige valor, descrição e categoria — não quinze campos.
 */
/** The account the money left first, then where it went; postings keep the order they were written in. */
function accountsByFlow(accounts: Transaction['accounts']): Transaction['accounts'] {
  return [...accounts].sort((a, b) => Number(isNegative(b.amount)) - Number(isNegative(a.amount)));
}

export function TransactionsPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<FormMode | null>(null);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [showExport, setShowExport] = useState(false);
  const [refundsOf, setRefundsOf] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);

  const { data: accounts, error: accountsError } = useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: () => api.get<Account[]>('/accounts'),
    // Contas arquivadas não aceitam movimentos: não são oferecidas nos formulários.
    select: (list) => list.filter((a) => a.status === 'ACTIVE'),
  });
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories/flat'),
  });
  // Archived cards cannot take purchases, but their debt can still be paid.
  const { data: allCards, error: cardsError } = useQuery<CardSummary[]>({
    queryKey: ['cards'],
    queryFn: () => api.get<CardSummary[]>('/cards'),
  });
  const { data: cards } = useQuery<CardSummary[]>({
    queryKey: ['cards'],
    queryFn: () => api.get<CardSummary[]>('/cards'),
    select: (list) => list.filter((c) => c.status === 'ACTIVE'),
  });

  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (kindFilter) query.set('kind', kindFilter);
  if (cursor) query.set('cursor', cursor);
  query.set('limit', '100');

  const transactionList = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: ['transactions', search, kindFilter, cursor],
    queryFn: () => api.get(`/transactions?${query.toString()}`),
  });
  const { data } = transactionList;

  const assetAccounts = accounts?.filter((a) => a.kind === 'ASSET') ?? [];
  // Um cartão alimentação paga despesas, mas não recebe receitas.
  const bankAccounts = assetAccounts.filter((a) => a.type !== 'MEAL_BENEFIT');
  const expenseCategories = categories?.filter((c) => c.type === 'EXPENSE' && c.parentId) ?? [];
  const incomeCategories = categories?.filter((c) => c.type === 'INCOME' && c.parentId) ?? [];

  // Proposta de regra depois de corrigir uma categoria: só cria com confirmação.
  const [proposal, setProposal] = useState<NonNullable<RuleProposal['proposal']> | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const recategorize = useMutation({
    mutationFn: async (v: { id: string; categoryId: string }) => {
      await api.patch(`/transactions/${v.id}/category`, { categoryId: v.categoryId });
      return api.get<RuleProposal>(`/transactions/${v.id}/rule-proposal`);
    },
    onSuccess: (r) => {
      setCategoryError(null);
      setProposal(r.proposal);
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => setCategoryError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'Erro ao mudar a categoria.'),
  });

  const createRule = useMutation({
    mutationFn: (p: NonNullable<RuleProposal['proposal']>) =>
      api.post('/categorization/rules', { matchType: p.matchType, pattern: p.pattern, categoryId: p.categoryId }),
    onSuccess: () => {
      setProposal(null);
      void queryClient.invalidateQueries({ queryKey: ['rules'] });
    },
  });

  // Cancelling keeps the record and its history; the server refuses what would break links.
  const [cancelling, setCancelling] = useState<Transaction | null>(null);
  const cancel = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.del(`/transactions/${v.id}`, { reason: v.reason }),
    onSuccess: () => {
      for (const key of ['statements', 'calendar', 'report-monthly', 'report-balances', 'bill-settlement', 'contract-audit', 'inbox']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      invalidate();
    },
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['cards'] });
    setMode(null);
  };

  return (
    <>
      <div className="page-header">
        <h1>Transações</h1>
        <div className="row">
          {canWrite(me) && (
            <>
              <button onClick={() => setMode(mode === 'expense' ? null : 'expense')}>Despesa</button>
              <button className="secondary" onClick={() => setMode(mode === 'income' ? null : 'income')}>
                Receita
              </button>
              <button
                className="secondary"
                onClick={() => setMode(mode === 'transfer' ? null : 'transfer')}
              >
                Transferência
              </button>
              <button
                className="secondary"
                onClick={() => setMode(mode === 'installment' ? null : 'installment')}
              >
                Parcelado
              </button>
            </>
          )}
          <button className="secondary" aria-expanded={showExport} onClick={() => setShowExport(!showExport)}>
            Exportar CSV
          </button>
        </div>
      </div>

      {mode === 'expense' && (
        <ExpenseForm
          accounts={assetAccounts}
          cards={cards ?? []}
          categories={expenseCategories}
          defaultCurrency={me.household.baseCurrency}
          onDone={invalidate}
        />
      )}
      {mode === 'income' && (
        <IncomeForm
          accounts={bankAccounts}
          categories={incomeCategories}
          defaultCurrency={me.household.baseCurrency}
          onDone={invalidate}
        />
      )}
      {mode === 'transfer' && (
        <TransferForm accounts={assetAccounts} cards={allCards ?? []} locale={locale} onDone={invalidate} />
      )}
      {mode === 'installment' && (
        <InstallmentForm
          cards={cards ?? []}
          categories={expenseCategories}
          defaultCurrency={me.household.baseCurrency}
          onDone={invalidate}
        />
      )}

      {showExport && <ExportPanel search={search} kind={kindFilter} />}

      <ErrorAlert error={accountsError ?? categoriesError ?? cardsError} />
      <ErrorAlert error={cancel.error} />
      {cancelling && (
        <ConfirmDialog
          title={`Anular «${cancelling.description}»?`}
          confirmLabel="Anular movimento"
          danger
          reasonLabel="Motivo (pelo menos 3 caracteres)"
          onCancel={() => setCancelling(null)}
          onConfirm={(reason) => {
            cancel.mutate({ id: cancelling.id, reason });
            setCancelling(null);
          }}
        >
          <p>
            Deixa de contar nos saldos, faturas e relatórios. O registo e o motivo ficam no histórico. Não se pode desfazer:
            se for engano, registe de novo.
            {cancelling.installment && ' Anula só esta prestação, não a compra parcelada inteira.'}
          </p>
        </ConfirmDialog>
      )}

      <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
        <div className="form-row">
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="search">Pesquisar</label>
            <input
              id="search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCursor(null); }}
              placeholder="Descrição…"
            />
          </div>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="kind">Tipo</label>
            <select id="kind" value={kindFilter} onChange={(e) => { setKindFilter(e.target.value); setCursor(null); }}>
              <option value="">Todos</option>
              <option value="EXPENSE">Despesa</option>
              <option value="INCOME">Receita</option>
              <option value="TRANSFER">Transferência</option>
              <option value="CARD_PAYMENT">Pagamento de fatura</option>
              <option value="BENEFIT_LOAD">Carregamento de benefício</option>
            </select>
          </div>
        </div>
      </div>

      {refundsOf && <RefundPanel key={refundsOf} me={me} transactionId={refundsOf} onClose={() => setRefundsOf(null)} />}

      {categoryError && (
        <div className="alert alert--error" role="alert">
          {categoryError}
        </div>
      )}
      {proposal && (
        <div className="card" role="status" style={{ marginBottom: 'var(--space-4)' }}>
          <h2>Criar regra para o futuro?</h2>
          <p className="small" style={{ marginTop: 0 }}>
            Descrições que começam por <strong>«{proposal.pattern}»</strong> passariam a sugerir a categoria{' '}
            <strong>{categories?.find((c) => c.id === proposal.categoryId)?.path ?? ''}</strong> nas próximas
            importações. {proposal.truncated ? 'Pelo menos ' : ''}
            {proposal.similarCount} movimento(s) já registados parecem-se com este e{' '}
            <strong>não serão alterados</strong>.
          </p>
          {proposal.conflictsWith && (
            <p className="small muted">Atenção: já existe a regra «{proposal.conflictsWith.name}» com outra categoria.</p>
          )}
          <div className="row">
            <button onClick={() => createRule.mutate(proposal)} disabled={createRule.isPending}>
              Criar regra
            </button>
            <button className="secondary" onClick={() => setProposal(null)}>
              Agora não
            </button>
          </div>
        </div>
      )}

      {!data ? (
        <QueryState query={transactionList}>{() => null}</QueryState>
      ) : data.items.length === 0 ? (
        <div className="card empty">
          {cursor ? (
            // A later page can come back empty (rows cancelled meanwhile): never claim there are none.
            <>
              <p>Esta página não tem movimentos.</p>
              <button type="button" className="secondary" onClick={() => setCursor(null)}>
                ← Primeira página
              </button>
            </>
          ) : search || kindFilter ? (
            <p>Nenhuma transação corresponde à pesquisa ou ao filtro.</p>
          ) : (
            <>
              <p>Sem transações.</p>
              <p className="small">Registe a primeira com os botões acima.</p>
            </>
          )}
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap table-wrap--reflow">
            <table className="table--reflow">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Categoria</th>
                  <th>Conta</th>
                  <th>Tipo</th>
                  <th className="num">Valor</th>
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((t) => (
                  <tr key={t.id}>
                    <td className="muted" data-label="Data">{formatDate(t.date, locale)}</td>
                    <td className="cell-text" data-label="Descrição">
                      {t.description}
                      {t.installment && (
                        <>
                          {' '}
                          <span className="badge badge--info">
                            {t.installment.sequence}/{t.installment.total}
                          </span>
                        </>
                      )}
                      {t.merchant && <div className="small muted">{t.merchant}</div>}
                    </td>
                    <td data-label="Categoria" className={t.kind === 'EXPENSE' || t.kind === 'INCOME' ? '' : 'muted'}>
                      {canWrite(me) && ((t.kind === 'EXPENSE' && !t.reversalOfId) || t.kind === 'INCOME') ? (
                        <select
                          aria-label={`Categoria de ${t.description}`}
                          style={{ minWidth: '13rem' }}
                          value={t.category?.id ?? ''}
                          disabled={recategorize.isPending}
                          onChange={(e) => e.target.value && recategorize.mutate({ id: t.id, categoryId: e.target.value })}
                        >
                          {!t.category && <option value="">Sem categoria</option>}
                          {(t.kind === 'EXPENSE' ? expenseCategories : incomeCategories).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.path}
                            </option>
                          ))}
                        </select>
                      ) : (
                        (t.category?.name ?? '—')
                      )}
                    </td>
                    <td className="muted" data-label="Conta">
                      {accountsByFlow(t.accounts).map((a) => a.name).join(' → ')}
                    </td>
                    <td data-label="Tipo">
                      <span
                        className={`badge ${
                          t.kind === 'INCOME'
                            ? 'badge--positive'
                            : t.kind === 'TRANSFER' || t.kind === 'CARD_PAYMENT' || t.kind === 'BENEFIT_LOAD'
                              ? 'badge--neutral'
                              : 'badge--negative'
                        }`}
                      >
                        {t.reversalOfId ? 'Estorno' : (KIND_LABELS[t.kind] ?? t.kind)}
                      </span>
                      <RefundCell t={t} locale={locale} writable={canWrite(me)} onOpen={() => setRefundsOf(t.id)} />
                    </td>
                    <td
                      data-label="Valor"
                      className={`num ${
                        t.kind === 'INCOME' || t.reversalOfId ? 'positive' : t.kind === 'EXPENSE' ? 'negative' : ''
                      }`}
                    >
                      {t.kind === 'INCOME' || t.reversalOfId ? '+' : t.kind === 'EXPENSE' ? '−' : ''}
                      {formatMoney(t.amount, t.currency, locale)}
                    </td>
                    <td>
                      {canWrite(me) && (
                        <button
                          type="button"
                          className="secondary small"
                          onClick={() => {
                            cancel.reset();
                            setCancelling(t);
                          }}
                          aria-label={`Anular ${t.description} de ${formatDate(t.date, locale)}`}
                        >
                          Anular
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(cursor || data.nextCursor) && (
            <div className="form-row" style={{ marginTop: 'var(--space-3)', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
              {cursor && (
                <button type="button" className="secondary" onClick={() => setCursor(null)}>
                  ← Primeira página
                </button>
              )}
              {data.nextCursor && (
                <button type="button" onClick={() => setCursor(data.nextCursor)}>
                  Próxima página →
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

/**
 * What the row says about refunds. A credit offers to be identified; an expense
 * shows the entry only once something is linked to it.
 */
function RefundCell({ t, locale, writable, onOpen }: { t: Transaction; locale: string; writable: boolean; onOpen: () => void }) {
  const linked = hasValue(t.refundLinked);
  const seen = linked || t.refundHistory === true;
  if (t.kind !== 'INCOME' && !(t.kind === 'EXPENSE' && !t.reversalOfId && seen)) return null;
  // Starting a refund is a write; a read-only member may only open the ones already recorded.
  if (!seen && !writable) return null;
  const label = seen ? 'Ver reembolsos' : 'Reembolso…';
  return (
    <div style={{ marginTop: 'var(--space-2)' }}>
      {linked && (
        <div className="small muted">
          {t.kind === 'INCOME' ? 'Identificado: ' : 'Reembolsado: '}
          {formatMoney(t.refundLinked, t.currency, locale)}
        </div>
      )}
      <button type="button" className="secondary small" style={{ whiteSpace: 'nowrap' }} onClick={onOpen} aria-label={`${label.replace('…', '')} de ${t.description}`}>
        {label}
      </button>
    </div>
  );
}

function FormShell({
  title,
  hint,
  children,
  onSubmit,
  pending,
  error,
  status,
  dirty = false,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  onSubmit: () => void;
  pending: boolean;
  error: { title: string; detail?: string; status?: number } | null;
  status?: 'idle' | 'pending' | 'error' | 'uncertain';
  /** Unsaved input: asks before the user leaves the page (UI-022). */
  dirty?: boolean;
}) {
  return (
    <>
    <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card"
      style={{ marginBottom: 'var(--space-5)' }}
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
      {error && (
        <div className="alert alert--error" role="alert">
          <strong>Erro:</strong> {translateError({ status: error.status, detail: error.detail, title: error.title })}
          {status === 'uncertain' && (
            <p className="small" style={{ marginTop: 'var(--space-2)' }}>
              O resultado é incerto. Revise os dados e tente novamente, ou cancele para descartar.
            </p>
          )}
        </div>
      )}
      {children}
      <button type="submit" disabled={pending || status === 'uncertain'}>
        {pending ? 'A guardar…' : status === 'uncertain' ? 'Resultado incerto' : 'Guardar'}
      </button>
    </form>
    </>
  );
}

function ExpenseForm({
  accounts,
  cards,
  categories,
  defaultCurrency,
  onDone,
}: {
  accounts: Account[];
  cards: CardSummary[];
  categories: Category[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [source, setSource] = useState('');
  const [date, setDate] = useState(todayIso());
  const [merchantName, setMerchantName] = useState('');
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');

  // A moeda é a da conta ou do cartão escolhido (nunca a moeda base por omissão).
  const sourceCurrency = source.startsWith('card:')
    ? cards.find((c) => c.id === source.slice(5))?.currency
    : accounts.find((a) => a.id === source)?.currency;

  const mutation = useMutation({
    mutationFn: () => {
      const isCard = source.startsWith('card:');
      return api.post('/transactions/expense', {
        ...(isCard ? { cardId: source.slice(5) } : { accountId: source }),
        categoryId,
        amount: toApiDecimal(amount, amountRule(sourceCurrency ?? defaultCurrency)),
        currency: sourceCurrency ?? defaultCurrency,
        date,
        description,
        merchantName: merchantName || undefined,
        idempotencyKey,
      });
    },
    onSuccess: () => {
      setErrorStatus('idle');
      onDone();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setErrorStatus('uncertain');
      } else {
        setErrorStatus('error');
      }
    },
  });

  const dirty = amount !== '' || description !== '' || categoryId !== '' || source !== '' || merchantName !== '';
  return (
    <FormShell
      title="Nova despesa"
      dirty={dirty}
      onSubmit={() => {
        setErrorStatus('pending');
        mutation.mutate();
      }}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: 'Erro de rede', detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="e-amount">Valor{sourceCurrency ? ` (${sourceCurrency})` : ''}</label>
          <DecimalInput
            id="e-amount"
            value={amount}
            onChange={setAmount}
            rule={amountRule(sourceCurrency ?? defaultCurrency)}
            placeholder="0,00"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="e-desc">Descrição</label>
          <input
            id="e-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="e-cat">Categoria</label>
          <select id="e-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">Escolher…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="e-source">Pago com</label>
          <select id="e-source" value={source} onChange={(e) => setSource(e.target.value)} required>
            <option value="">Escolher…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {cards.map((c) => (
              <option key={c.id} value={`card:${c.id}`}>
                {c.name} (cartão)
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="e-date">Data</label>
          <input id="e-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="e-merchant">Estabelecimento</label>
          <input
            id="e-merchant"
            value={merchantName}
            onChange={(e) => setMerchantName(e.target.value)}
            placeholder="Opcional"
          />
        </div>
      </div>
    </FormShell>
  );
}

function IncomeForm({
  accounts,
  categories,
  defaultCurrency,
  onDone,
}: {
  accounts: Account[];
  categories: Category[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');

  const accountCurrency = accounts.find((a) => a.id === accountId)?.currency;

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/transactions/income', {
        accountId,
        categoryId,
        amount: toApiDecimal(amount, amountRule(accountCurrency ?? defaultCurrency)),
        currency: accountCurrency ?? defaultCurrency,
        date,
        description,
        idempotencyKey,
      }),
    onSuccess: () => {
      setErrorStatus('idle');
      onDone();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setErrorStatus('uncertain');
      } else {
        setErrorStatus('error');
      }
    },
  });

  const dirty = amount !== '' || description !== '' || categoryId !== '' || accountId !== '';
  return (
    <FormShell
      title="Nova receita"
      dirty={dirty}
      onSubmit={() => {
        setErrorStatus('pending');
        mutation.mutate();
      }}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: 'Erro de rede', detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="i-amount">Valor</label>
          <DecimalInput
            id="i-amount"
            value={amount}
            onChange={setAmount}
            rule={amountRule(accountCurrency ?? defaultCurrency)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="i-desc">Descrição</label>
          <input id="i-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="i-cat">Categoria</label>
          <select id="i-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">Escolher…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="i-acc">Conta</label>
          <select id="i-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
            <option value="">Escolher…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="i-date">Data</label>
          <input id="i-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
      </div>
    </FormShell>
  );
}

function TransferForm({
  accounts,
  cards,
  locale,
  onDone,
}: {
  accounts: Account[];
  cards: CardSummary[];
  locale: string;
  onDone: () => void;
}) {
  // O dinheiro não sai de um cartão alimentação; pode entrar (carregamento próprio).
  const sources = accounts.filter((a) => a.type !== 'MEAL_BENEFIT');
  const [fromAccountId, setFrom] = useState('');
  const [toAccountId, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('Transferência');
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [errorStatus, setErrorStatus] = useState<'idle' | 'pending' | 'error' | 'uncertain'>('idle');

  // A card as destination is a card payment, not a transfer (C9).
  const targetCard = cards.find((c) => `card:${c.id}` === toAccountId);
  const fromAccount = accounts.find((a) => a.id === fromAccountId);
  const toAccount = accounts.find((a) => a.id === toAccountId);
  const crossCurrency =
    fromAccount && toAccount && fromAccount.currency !== toAccount.currency;
  const [receivedAmount, setReceivedAmount] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/transactions/transfer', {
        fromAccountId,
        toAccountId,
        amount: toApiDecimal(amount, amountRule(fromAccount?.currency ?? 'EUR')),
        currency: fromAccount?.currency ?? 'EUR',
        ...(crossCurrency
          ? { receivedAmount: toApiDecimal(receivedAmount, amountRule(toAccount.currency)), receivedCurrency: toAccount?.currency }
          : {}),
        date,
        description,
        idempotencyKey,
      }),
    onSuccess: () => {
      setErrorStatus('idle');
      onDone();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setErrorStatus('uncertain');
      } else {
        setErrorStatus('error');
      }
    },
  });

  if (targetCard) {
    return (
      <div style={{ marginBottom: 'var(--space-5)' }}>
        <p className="small muted">
          Enviar dinheiro para um cartão é pagar o cartão: abate a dívida e a fatura. Se a conta de origem estiver noutra
          moeda, transfira primeiro para uma conta na moeda do cartão.
        </p>
        <CardPaymentForm
          key={targetCard.id}
          card={targetCard}
          accounts={accounts}
          locale={locale}
          initialFromAccountId={fromAccount?.currency === targetCard.currency ? fromAccountId : undefined}
          onDone={onDone}
          onCancel={() => setTo('')}
        />
      </div>
    );
  }

  const dirty =
    fromAccountId !== '' || toAccountId !== '' || amount !== '' || receivedAmount !== '' || description !== 'Transferência';
  return (
    <FormShell
      title="Transferência entre contas"
      dirty={dirty}
      hint="Uma transferência entre contas próprias não é receita nem despesa."
      onSubmit={() => {
        setErrorStatus('pending');
        mutation.mutate();
      }}
      pending={mutation.isPending}
      error={
        mutation.error instanceof ApiError
          ? { ...mutation.error.problem, status: mutation.error.status }
          : mutation.error instanceof NetworkError
            ? { title: 'Erro de rede', detail: mutation.error.message, status: 0 }
            : null
      }
      status={errorStatus}
    >
      <div className="form-row">
        <div className="field">
          <label htmlFor="t-from">De</label>
          <select id="t-from" value={fromAccountId} onChange={(e) => setFrom(e.target.value)} required>
            <option value="">Escolher…</option>
            {sources.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-to">Para</label>
          <select id="t-to" value={toAccountId} onChange={(e) => setTo(e.target.value)} required>
            <option value="">Escolher…</option>
            {accounts
              .filter((a) => a.id !== fromAccountId)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency})
                </option>
              ))}
            {cards.length > 0 && (
              <optgroup label="Pagar cartão de crédito">
                {cards.map((c) => (
                  <option key={c.id} value={`card:${c.id}`}>
                    Cartão {c.name} ({c.currency})
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-amount">Valor enviado {fromAccount ? `(${fromAccount.currency})` : ''}</label>
          <DecimalInput
            id="t-amount"
            value={amount}
            onChange={setAmount}
            rule={amountRule(fromAccount?.currency ?? 'EUR')}
            required
          />
        </div>
        {crossCurrency && (
          <div className="field">
            <label htmlFor="t-received">Valor recebido ({toAccount?.currency})</label>
            <DecimalInput
              id="t-received"
              value={receivedAmount}
              onChange={setReceivedAmount}
              rule={amountRule(toAccount?.currency ?? 'EUR')}
              required
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="t-date">Data</label>
          <input id="t-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="t-desc">Descrição</label>
          <input id="t-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
      </div>
    </FormShell>
  );
}

function InstallmentForm({
  cards,
  categories,
  defaultCurrency,
  onDone,
}: {
  cards: CardSummary[];
  categories: Category[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const [cardId, setCardId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [totalAmount, setTotal] = useState('');
  const [installmentCount, setCount] = useState('10');
  const [description, setDescription] = useState('');
  const [purchaseDate, setDate] = useState(todayIso());
  const [firstStatementMonth, setFirstMonth] = useState('');

  const cardCurrency = cards.find((c) => c.id === cardId)?.currency;

  const mutation = useMutation({
    mutationFn: () =>
      api.post('/transactions/installment-purchase', {
        cardId,
        categoryId,
        totalAmount: toApiDecimal(totalAmount, amountRule(cardCurrency ?? defaultCurrency)),
        installmentCount: Number(installmentCount),
        currency: cardCurrency ?? defaultCurrency,
        purchaseDate,
        description,
        firstStatementMonth: firstStatementMonth || undefined,
      }),
    onSuccess: onDone,
  });

  const preview = installmentPreview(totalAmount, installmentCount, cardCurrency ?? defaultCurrency);

  const dirty = cardId !== '' || categoryId !== '' || totalAmount !== '' || description !== '' || firstStatementMonth !== '';
  return (
    <FormShell
      title="Compra parcelada"
      dirty={dirty}
      hint="Registada uma vez. A 1.ª parcela entra na fatura do ciclo da compra (conforme o fecho do cartão); as seguintes, uma por mês."
      onSubmit={() => mutation.mutate()}
      pending={mutation.isPending}
      error={mutation.error instanceof ApiError ? mutation.error.problem : null}
    >
      {cards.length === 0 && (
        <div className="alert alert--error" role="alert">Crie primeiro um cartão em “Cartões”.</div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="p-card">Cartão</label>
          <select id="p-card" value={cardId} onChange={(e) => setCardId(e.target.value)} required>
            <option value="">Escolher…</option>
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-total">Valor total</label>
          <DecimalInput
            id="p-total"
            value={totalAmount}
            onChange={setTotal}
            rule={amountRule(cardCurrency ?? defaultCurrency)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="p-count">Parcelas</label>
          <input
            id="p-count"
            type="number"
            min={1}
            max={120}
            value={installmentCount}
            onChange={(e) => setCount(e.target.value)}
            required
            aria-describedby="p-preview"
          />
          {preview && (
            <span id="p-preview" className="small muted">
              ≈ {preview} por parcela
            </span>
          )}
        </div>
        <div className="field">
          <label htmlFor="p-cat">Categoria</label>
          <select id="p-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">Escolher…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-desc">Descrição</label>
          <input id="p-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="p-date">Data da compra</label>
          <input id="p-date" type="date" value={purchaseDate} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="p-first">Fatura da 1.ª parcela (opcional)</label>
          <input id="p-first" type="month" value={firstStatementMonth} onChange={(e) => setFirstMonth(e.target.value)} aria-describedby="p-first-hint" />
          <span id="p-first-hint" className="small muted">
            Mês em que fecha a fatura. Em branco: a fatura do ciclo da compra, conforme o dia de fecho do cartão.
          </span>
        </div>
      </div>
    </FormShell>
  );
}

/**
 * Exportação CSV. O servidor decide o conteúdo (sempre só deste household) e
 * respeita a pesquisa e o tipo escolhidos acima. «Simples»: uma linha por
 * transação. «Contabilística»: uma linha por lançamento (cada transação aparece
 * em conta e categoria). Cada linha traz a sua moeda; nada é somado entre moedas.
 */
function ExportPanel({ search, kind }: { search: string; kind: string }) {
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [mode, setMode] = useState<'simple' | 'ledger'>('simple');

  const params = new URLSearchParams({ from, to, mode });
  if (search) params.set('search', search);
  if (kind) params.set('kind', kind);
  const invalid = !from || !to || from > to;

  return (
    <div className="card stack" style={{ marginBottom: 'var(--space-4)' }}>
      <h2 style={{ margin: 0 }}>Exportar CSV</h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="x-from">De</label>
          <input id="x-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="x-to">Até</label>
          <input id="x-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="x-mode">Formato</label>
          <select id="x-mode" value={mode} onChange={(e) => setMode(e.target.value as 'simple' | 'ledger')}>
            <option value="simple">Simples — uma linha por transação</option>
            <option value="ledger">Contabilística — uma linha por lançamento</option>
          </select>
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {search || kind ? 'Respeita a pesquisa e o tipo escolhidos abaixo. ' : ''}Os valores mantêm a moeda de cada movimento.
        {mode === 'simple'
          ? ' Transferências aparecem numa só linha, com a conta e o valor de destino em colunas próprias.'
          : ' Cada transação aparece duas vezes (conta e categoria), como num razão.'}
      </p>
      <div className="row">
        {invalid ? (
          <button disabled>Descarregar CSV</button>
        ) : (
          <a className="button" href={`/api/v1/reports/export/transactions?${params.toString()}`} download>
            Descarregar CSV
          </a>
        )}
      </div>
    </div>
  );
}
