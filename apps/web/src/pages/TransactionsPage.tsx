import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type CardSummary, type Category, type Me, type RuleProposal, type Transaction } from '../lib/api';
import { KIND_LABELS, formatDate, formatMoney, isNegative } from '../lib/format';
import { RefundPanel } from './RefundPanel';
import { canWrite } from '../lib/permissions';
import { ConfirmDialog, ErrorAlert, QueryState } from '../ui';
import { RefundCell } from './RefundCell';
import { ExpenseForm } from './ExpenseForm';
import { IncomeForm } from './IncomeForm';
import { TransferForm } from './TransferForm';
import { InstallmentForm } from './InstallmentForm';
import { ExportPanel } from './ExportPanel';

type FormMode = 'expense' | 'income' | 'transfer' | 'installment';

/**
 * Divulgação progressiva: os campos comuns aparecem primeiro. Uma despesa
 * simples exige valor, descrição e categoria — não quinze campos.
 */
/** The account the money left first, then where it went; postings keep the order they were written in. */
function accountsByFlow(accounts: Transaction['accounts']): Transaction['accounts'] {
  return [...accounts].sort((a, b) => (isNegative(b.amount) ? 1 : 0) - (isNegative(a.amount) ? 1 : 0));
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
                      {t.received && (
                        <div className="small muted">
                          → recebido {formatMoney(t.received.amount, t.received.currency, locale)}
                        </div>
                      )}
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

