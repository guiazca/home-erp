import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trans, useTranslation } from 'react-i18next';
import { api, type Account, type CardSummary, type Category, type Me, type RuleProposal, type Transaction } from '../../../lib/api';
import { KIND_LABELS, formatDate, formatMoney, isNegative } from '../../../lib/format';
import { RefundPanel } from './RefundPanel';
import { canWrite } from '../../../lib/permissions';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  QueryState,
  Select,
  SelectField,
  TextField,
  problemMessage,
} from '../../../ui';
import { RefundCell } from './RefundCell';
import { ExpenseForm } from './ExpenseForm';
import { CorrectExpenseForm, canCorrect } from './CorrectExpenseForm';
import { IncomeForm } from './IncomeForm';
import { TransferForm } from './TransferForm';
import { InstallmentForm } from './InstallmentForm';
import { ExportPanel } from './ExportPanel';
import { useDebouncedValue } from '../../../lib/use-debounced-value';
import { queryKeys } from '../../../lib/query-keys';

/** Pause in typing after which the search is sent to the server. */
const SEARCH_DEBOUNCE_MS = 300;
/** Movements per page of the list. */
const PAGE_LIMIT = 100;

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
  const { t } = useTranslation('transactions');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<FormMode | null>(null);
  const [searchText, setSearchText] = useState('');
  const search = useDebouncedValue(searchText, SEARCH_DEBOUNCE_MS);
  const [kindFilter, setKindFilter] = useState('');
  const [showExport, setShowExport] = useState(false);
  const [refundsOf, setRefundsOf] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);

  const { data: accounts, error: accountsError } = useQuery<Account[]>({
    queryKey: queryKeys.accounts.all,
    queryFn: () => api.get<Account[]>('/finance/accounts'),
    // Contas arquivadas não aceitam movimentos: não são oferecidas nos formulários.
    select: (list) => list.filter((a) => a.status === 'ACTIVE'),
  });
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });
  // Archived cards cannot take purchases, but their debt can still be paid.
  const { data: allCards, error: cardsError } = useQuery<CardSummary[]>({
    queryKey: queryKeys.cards.all,
    queryFn: () => api.get<CardSummary[]>('/finance/cards'),
  });
  const { data: cards } = useQuery<CardSummary[]>({
    queryKey: queryKeys.cards.all,
    queryFn: () => api.get<CardSummary[]>('/finance/cards'),
    select: (list) => list.filter((c) => c.status === 'ACTIVE'),
  });

  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (kindFilter) query.set('kind', kindFilter);
  if (cursor) query.set('cursor', cursor);
  query.set('limit', String(PAGE_LIMIT));

  const transactionList = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: queryKeys.transactions.list(search, kindFilter, cursor),
    queryFn: () => api.get(`/finance/transactions?${query.toString()}`),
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
      await api.patch(`/finance/transactions/${v.id}/category`, { categoryId: v.categoryId });
      return api.get<RuleProposal>(`/finance/transactions/${v.id}/rule-proposal`);
    },
    onSuccess: (r) => {
      setCategoryError(null);
      // The failure of an earlier proposal does not belong to this one.
      createRule.reset();
      setProposal(r.proposal);
      // A new category moves the spend between budget lines.
      void queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.budget.all });
    },
    onError: (e) => setCategoryError(problemMessage(e)),
  });

  const createRule = useMutation({
    mutationFn: (p: NonNullable<RuleProposal['proposal']>) =>
      api.post('/finance/categorization/rules', { matchType: p.matchType, pattern: p.pattern, categoryId: p.categoryId }),
    onSuccess: () => {
      setProposal(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.rules.all });
    },
  });

  // Cancelling keeps the record and its history; the server refuses what would break links.
  const [cancelling, setCancelling] = useState<Transaction | null>(null);
  const [correcting, setCorrecting] = useState<Transaction | null>(null);
  // A whole installment purchase is voided by its plan, a single movement by its id.
  const [cancellingPlan, setCancellingPlan] = useState<NonNullable<Transaction['installment']> | null>(null);
  const cancel = useMutation({
    mutationFn: (v: { id: string; reason: string } | { planId: string; reason: string }) =>
      api.del('planId' in v ? `/finance/transactions/installment-plans/${v.planId}` : `/finance/transactions/${v.id}`, {
        reason: v.reason,
      }),
    onSuccess: () => {
      for (const queryKey of [
        queryKeys.statements.all,
        queryKeys.calendar.all,
        queryKeys.reportMonthly.all,
        queryKeys.reportBalances.all,
        queryKeys.billSettlement.all,
        queryKeys.contractAudit.all,
        queryKeys.inbox.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      invalidate();
    },
  });

  // A movement made by pairing is undone, not cancelled: the two originals come back (FIN-019).
  const [unpairing, setUnpairing] = useState<Transaction | null>(null);
  const unpair = useMutation({
    mutationFn: (v: { id: string; reason: string }) => api.post(`/finance/transfers/${v.id}/unpair`, { reason: v.reason }),
    onSuccess: () => {
      for (const queryKey of [
        queryKeys.transferCandidates.all,
        queryKeys.statements.all,
        queryKeys.calendar.all,
        queryKeys.reportMonthly.all,
        queryKeys.reportBalances.all,
        queryKeys.inbox.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
      invalidate();
    },
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.cards.all });
    // Budget spend is read from postings: any created or cancelled movement changes it.
    void queryClient.invalidateQueries({ queryKey: queryKeys.budget.all });
    setMode(null);
  };

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        <div className="row">
          {canWrite(me) && (
            <>
              <Button onClick={() => setMode(mode === 'expense' ? null : 'expense')}>{t('actions.expense')}</Button>
              <Button variant="secondary" onClick={() => setMode(mode === 'income' ? null : 'income')}>
                {t('actions.income')}
              </Button>
              <Button variant="secondary" onClick={() => setMode(mode === 'transfer' ? null : 'transfer')}>
                {t('actions.transfer')}
              </Button>
              <Button variant="secondary" onClick={() => setMode(mode === 'installment' ? null : 'installment')}>
                {t('actions.installment')}
              </Button>
            </>
          )}
          <Button variant="secondary" aria-expanded={showExport} onClick={() => setShowExport(!showExport)}>
            {t('actions.exportCsv')}
          </Button>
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
        <IncomeForm accounts={bankAccounts} categories={incomeCategories} defaultCurrency={me.household.baseCurrency} onDone={invalidate} />
      )}
      {mode === 'transfer' && (
        <TransferForm
          accounts={assetAccounts}
          cards={allCards ?? []}
          locale={locale}
          baseCurrency={me.household.baseCurrency}
          onDone={invalidate}
        />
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
      <ErrorAlert error={unpair.error} />
      {correcting && (
        <CorrectExpenseForm
          transaction={correcting}
          categories={expenseCategories}
          onCancel={() => setCorrecting(null)}
          onDone={() => {
            setCorrecting(null);
            for (const queryKey of [
              queryKeys.statements.all,
              queryKeys.calendar.all,
              queryKeys.reportMonthly.all,
              queryKeys.reportBalances.all,
              queryKeys.billSettlement.all,
              queryKeys.contractAudit.all,
              queryKeys.inbox.all,
            ]) {
              void queryClient.invalidateQueries({ queryKey });
            }
            invalidate();
          }}
        />
      )}
      {cancelling && (
        <ConfirmDialog
          title={t('cancel.title', { description: cancelling.description })}
          confirmLabel={t('cancel.confirm')}
          danger
          reasonLabel={t('cancel.reasonLabel')}
          onCancel={() => setCancelling(null)}
          onConfirm={(reason) => {
            cancel.mutate({ id: cancelling.id, reason });
            setCancelling(null);
          }}
        >
          <p>{cancelling.installment ? t('cancel.bodyInstallment') : t('cancel.body')}</p>
        </ConfirmDialog>
      )}

      {cancellingPlan && (
        <ConfirmDialog
          title={t('cancelPlan.title', { description: cancellingPlan.planDescription })}
          confirmLabel={t('cancelPlan.confirm')}
          danger
          reasonLabel={t('cancel.reasonLabel')}
          onCancel={() => setCancellingPlan(null)}
          onConfirm={(reason) => {
            cancel.mutate({ planId: cancellingPlan.planId, reason });
            setCancellingPlan(null);
          }}
        >
          <p>{t('cancelPlan.body', { total: cancellingPlan.total })}</p>
        </ConfirmDialog>
      )}

      {unpairing && (
        <ConfirmDialog
          title={t('unpair.title', { description: unpairing.description })}
          confirmLabel={t('unpair.confirm')}
          danger
          reasonLabel={t('unpair.reasonLabel')}
          onCancel={() => setUnpairing(null)}
          onConfirm={(reason) => {
            unpair.mutate({ id: unpairing.id, reason });
            setUnpairing(null);
          }}
        >
          <p>{t('unpair.body')}</p>
        </ConfirmDialog>
      )}

      <div className="card below">
        <div className="form-row filters-row">
          <TextField
            label={t('filters.search')}
            value={searchText}
            onChange={(value) => {
              setSearchText(value);
              setCursor(null);
            }}
            placeholder={t('filters.searchPlaceholder')}
          />
          <SelectField
            label={t('filters.kind')}
            value={kindFilter}
            onChange={(value) => {
              setKindFilter(value);
              setCursor(null);
            }}
          >
            <option value="">{t('filters.all')}</option>
            <option value="EXPENSE">{t('filters.expense')}</option>
            <option value="INCOME">{t('filters.income')}</option>
            <option value="TRANSFER">{t('filters.transfer')}</option>
            <option value="CARD_PAYMENT">{t('filters.cardPayment')}</option>
            <option value="BENEFIT_LOAD">{t('filters.benefitLoad')}</option>
          </SelectField>
        </div>
      </div>

      {refundsOf && <RefundPanel key={refundsOf} me={me} transactionId={refundsOf} onClose={() => setRefundsOf(null)} />}

      {categoryError && <Alert>{categoryError}</Alert>}
      {proposal && (
        <div className="card below" role="status">
          <h2>{t('rule.title')}</h2>
          <p className="small rule-text">
            <Trans
              ns="transactions"
              i18nKey={proposal.truncated ? 'rule.descriptionTruncated' : 'rule.description'}
              values={{
                pattern: proposal.pattern,
                category: categories?.find((c) => c.id === proposal.categoryId)?.path ?? '',
                similar: proposal.similarCount,
              }}
              components={{ strong: <strong /> }}
            />
          </p>
          <ErrorAlert error={createRule.error} />
          {proposal.conflictsWith && <p className="small muted">{t('rule.conflict', { name: proposal.conflictsWith.name })}</p>}
          <div className="row">
            <Button onClick={() => createRule.mutate(proposal)} disabled={createRule.isPending}>
              {t('rule.create')}
            </Button>
            <Button variant="secondary" onClick={() => setProposal(null)}>
              {t('rule.later')}
            </Button>
          </div>
        </div>
      )}

      {!data ? (
        <QueryState query={transactionList}>{() => null}</QueryState>
      ) : data.items.length === 0 ? (
        // A later page can come back empty (rows cancelled meanwhile): never claim there are none.
        cursor ? (
          <EmptyState title={t('empty.page')}>
            <Button variant="secondary" onClick={() => setCursor(null)}>
              {t('pagination.first')}
            </Button>
          </EmptyState>
        ) : search || kindFilter ? (
          <EmptyState title={t('empty.filtered')} />
        ) : (
          <EmptyState title={t('empty.none')}>{t('empty.addFirst')}</EmptyState>
        )
      ) : (
        <div className="card">
          <div className="table-wrap table-wrap--reflow">
            <table className="table--reflow">
              <thead>
                <tr>
                  <th>{t('table.date')}</th>
                  <th>{t('table.description')}</th>
                  <th>{t('table.category')}</th>
                  <th>{t('table.account')}</th>
                  <th>{t('table.kind')}</th>
                  <th className="num">{t('table.amount')}</th>
                  <th aria-label={t('table.actions')} />
                </tr>
              </thead>
              <tbody>
                {data.items.map((tx) => (
                  <tr key={tx.id}>
                    <td className="muted" data-label={t('table.date')}>
                      {formatDate(tx.date, locale)}
                    </td>
                    <td className="cell-text" data-label={t('table.description')}>
                      {tx.description}
                      {/* The «(n/m)» number is already in the description: no second badge (QA 1.2, D3). */}
                      {tx.merchant && <div className="small muted">{tx.merchant}</div>}
                    </td>
                    <td data-label={t('table.category')} className={tx.kind === 'EXPENSE' || tx.kind === 'INCOME' ? '' : 'muted'}>
                      {canWrite(me) && ((tx.kind === 'EXPENSE' && !tx.reversalOfId) || tx.kind === 'INCOME') ? (
                        <Select
                          aria-label={t('table.categoryFor', { description: tx.description })}
                          className="select-wide"
                          value={tx.category?.id ?? ''}
                          disabled={recategorize.isPending}
                          onChange={(value) => value && recategorize.mutate({ id: tx.id, categoryId: value })}
                        >
                          {!tx.category && <option value="">{t('table.noCategory')}</option>}
                          {(tx.kind === 'EXPENSE' ? expenseCategories : incomeCategories).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.path}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        (tx.category?.name ?? '—')
                      )}
                    </td>
                    <td className="muted" data-label={t('table.account')}>
                      {accountsByFlow(tx.accounts)
                        .map((a) => a.name)
                        .join(' → ')}
                    </td>
                    <td data-label={t('table.kind')}>
                      <Badge
                        tone={
                          tx.kind === 'INCOME'
                            ? 'positive'
                            : tx.kind === 'TRANSFER' || tx.kind === 'CARD_PAYMENT' || tx.kind === 'BENEFIT_LOAD'
                              ? 'neutral'
                              : 'negative'
                        }
                      >
                        {tx.reversalOfId ? t('table.reversal') : (KIND_LABELS[tx.kind] ?? tx.kind)}
                      </Badge>
                      <RefundCell t={tx} locale={locale} writable={canWrite(me)} onOpen={() => setRefundsOf(tx.id)} />
                    </td>
                    <td
                      data-label={t('table.amount')}
                      className={`num ${tx.kind === 'INCOME' || tx.reversalOfId ? 'positive' : tx.kind === 'EXPENSE' ? 'negative' : ''}`}
                    >
                      {tx.kind === 'INCOME' || tx.reversalOfId ? '+' : tx.kind === 'EXPENSE' ? '−' : ''}
                      {formatMoney(tx.amount, tx.currency, locale)}
                      {tx.received && (
                        <div className="small muted">
                          {t('table.received', { amount: formatMoney(tx.received.amount, tx.received.currency, locale) })}
                        </div>
                      )}
                    </td>
                    <td>
                      {canWrite(me) && canCorrect(tx) && (
                        <Button
                          variant="secondary"
                          className="small"
                          onClick={() => setCorrecting(tx)}
                          aria-label={t('correct.rowAria', { description: tx.description, date: formatDate(tx.date, locale) })}
                        >
                          {t('correct.rowButton')}
                        </Button>
                      )}
                      {canWrite(me) && tx.paired && (
                        <Button
                          variant="secondary"
                          className="small"
                          onClick={() => {
                            unpair.reset();
                            setUnpairing(tx);
                          }}
                          aria-label={t('unpair.rowAria', { description: tx.description, date: formatDate(tx.date, locale) })}
                        >
                          {t('unpair.rowButton')}
                        </Button>
                      )}
                      {canWrite(me) && !tx.paired && (
                        <Button
                          variant="secondary"
                          className="small"
                          onClick={() => {
                            cancel.reset();
                            setCancelling(tx);
                          }}
                          aria-label={t('cancel.rowAria', { description: tx.description, date: formatDate(tx.date, locale) })}
                        >
                          {t('cancel.rowButton')}
                        </Button>
                      )}
                      {canWrite(me) && tx.installment && (
                        <Button
                          variant="secondary"
                          className="small"
                          onClick={() => {
                            cancel.reset();
                            setCancellingPlan(tx.installment);
                          }}
                          aria-label={t('cancelPlan.rowAria', { description: tx.description, date: formatDate(tx.date, locale) })}
                        >
                          {t('cancelPlan.rowButton')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(cursor || data.nextCursor) && (
            <div className="form-row form-row--end">
              {cursor && (
                <Button variant="secondary" onClick={() => setCursor(null)}>
                  {t('pagination.first')}
                </Button>
              )}
              {data.nextCursor && <Button onClick={() => setCursor(data.nextCursor)}>{t('pagination.next')}</Button>}
            </div>
          )}
        </div>
      )}
    </>
  );
}
