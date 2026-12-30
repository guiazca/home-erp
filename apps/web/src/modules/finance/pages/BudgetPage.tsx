import {
  Badge,
  Button,
  ConfirmDialog,
  ErrorAlert,
  MoneyField,
  QueryState,
  SelectField,
  UnsavedChangesGuard,
  useFocusOnOpen,
  useIsDirty,
} from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  type Account,
  api,
  type BudgetCurrencyStatus,
  type BudgetLevel,
  type BudgetLineStatus,
  type BudgetStatus,
  type Category,
  type Me,
} from '../../../lib/api';
import { currentMonth, formatMoney, formatPercent, signOf } from '../../../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../../../lib/amount';
import { hasValue } from '../../../lib/refunds';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Orçamentos mensais.
 *
 * Um limite por categoria, mês e moeda. EUR e BRL nunca se somam: cada moeda
 * tem a sua secção. O gasto e as percentagens vêm do servidor (sem regras
 * financeiras aqui). O estado nunca é comunicado só por cor: há rótulo e barra.
 */

const LEVEL_TONE: Record<BudgetLevel, 'positive' | 'warning' | 'negative'> = {
  OK: 'positive',
  NEAR: 'warning',
  OVER: 'negative',
};

const LEVEL_COLOR: Record<BudgetLevel, string> = {
  OK: 'var(--color-positive)',
  NEAR: 'var(--color-warning)',
  OVER: 'var(--color-negative)',
};

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function monthLabel(month: string, locale: string): string {
  const [y, m] = month.split('-').map(Number);
  const text = new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function BudgetPage({ me }: { me: Me }) {
  const { t } = useTranslation('budget');
  const writable = canWrite(me);
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(currentMonth());
  const [adding, setAdding] = useState(false);

  const budget = useQuery<BudgetStatus>({
    queryKey: queryKeys.budget.month(month),
    queryFn: () => api.get<BudgetStatus>(`/finance/budgets/status?month=${month}-15`),
  });
  const status = budget.data;
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.budget.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
  };

  const expenseCategories = (categories ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);
  const currencies = [...new Set([me.household.baseCurrency, ...(status?.currencies ?? [])])];

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{t('title')}</h1>
          <p className="muted small flush">{t('intro')}</p>
        </div>
        {writable && <Button onClick={() => setAdding(!adding)}>{adding ? t('common:cancel') : t('newLimit')}</Button>}
      </div>

      <div className="row budget-nav">
        <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t('previousMonth')}>
          ‹
        </Button>
        <strong className="budget-month-label">{monthLabel(month, locale)}</strong>
        <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t('nextMonth')}>
          ›
        </Button>
        <input
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          aria-label={t('chooseMonth')}
          className="budget-month-input"
        />
        {month !== currentMonth() && (
          <Button variant="secondary" onClick={() => setMonth(currentMonth())}>
            {t('currentMonth')}
          </Button>
        )}
      </div>

      {adding && writable && (
        <LimitForm
          month={month}
          categories={expenseCategories}
          currencies={currencies}
          defaultCurrency={me.household.baseCurrency}
          onDone={() => {
            setAdding(false);
            refresh();
          }}
        />
      )}

      <ErrorAlert error={categoriesError} />

      {!status ? (
        <QueryState query={budget}>{() => null}</QueryState>
      ) : status.byCurrency.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{t('empty.hint')}</p>
        </div>
      ) : (
        <div className="stack">
          {status.byCurrency.map((c) => (
            <CurrencySection key={c.currency} data={c} month={month} locale={locale} writable={writable} onChanged={refresh} />
          ))}
        </div>
      )}
    </>
  );
}

function Bar({ percent, level, label }: { percent: string; level: BudgetLevel; label: string }) {
  // eslint-disable-next-line no-restricted-syntax -- largura da barra (CSS), não é montante
  const width = Math.max(0, Math.min(Number(percent), 100));
  return (
    <div role="img" aria-label={label} className="budget-bar">
      <div className="budget-bar-fill" style={{ width: `${width}%`, background: LEVEL_COLOR[level] }} />
      {/* marca dos 80% */}
      <div className="budget-bar-mark" />
    </div>
  );
}

function CurrencySection({
  data,
  month,
  locale,
  writable,
  onChanged,
}: {
  data: BudgetCurrencyStatus;
  month: string;
  locale: string;
  writable: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation('budget');
  const totals = data.totals;
  const hasLimits = data.lines.length > 0;
  const fmt = (v: string) => formatMoney(v, data.currency, locale);

  return (
    <section className="card">
      <h2 className="flush">{data.currency}</h2>

      <div className="grid grid--stats">
        <div>
          <div className="stat__label">{t('currency.planned')}</div>
          <div className="stat__value">{fmt(totals.planned)}</div>
        </div>
        <div>
          <div className="stat__label">{t('currency.spent')}</div>
          <div className="stat__value">{fmt(hasLimits ? totals.spent : totals.totalSpent)}</div>
        </div>
        <div>
          <div className="stat__label">{t('currency.available')}</div>
          <div className={`stat__value ${signOf(totals.available) < 0 ? 'negative' : 'positive'}`}>{fmt(totals.available)}</div>
        </div>
      </div>

      {hasLimits && (
        <div className="budget-total-usage">
          <div className="row budget-badge-row">
            <Badge tone={LEVEL_TONE[totals.status]}>{t(`level.${totals.status}`)}</Badge>
            <span className="small muted">{t('currency.usedOfPlanned', { percent: formatPercent(totals.usedPercent, locale) })}</span>
          </div>
          <Bar
            percent={totals.usedPercent}
            level={totals.status}
            label={t('currency.barTotal', { percent: formatPercent(totals.usedPercent, locale) })}
          />
        </div>
      )}

      {hasValue(totals.totalRefunded) && (
        <p className="small flush">
          {t('currency.breakdown', { gross: fmt(totals.totalGross), refunds: fmt(totals.totalRefunded), net: fmt(totals.totalSpent) })}
        </p>
      )}

      {signOf(totals.unbudgetedSpend) !== 0 && (
        <p className="small flush">
          {t('currency.unbudgeted')} <strong className="negative">{fmt(totals.unbudgetedSpend)}</strong>
          {hasLimits && <> · {t('currency.totalOfMonth', { total: fmt(totals.totalSpent) })}</>}
        </p>
      )}

      <div className="stack budget-lines">
        {data.lines.map((line) => (
          <LineCard
            // The month is part of the identity: a cached month replaces the data without unmounting, and an
            // edit left open would otherwise save the limit of one month into another.
            key={`${month}-${line.categoryId}`}
            line={line}
            currency={data.currency}
            month={month}
            locale={locale}
            writable={writable}
            onChanged={onChanged}
          />
        ))}
      </div>
    </section>
  );
}

function LineCard({
  line,
  currency,
  month,
  locale,
  writable,
  onChanged,
}: {
  line: BudgetLineStatus;
  currency: string;
  month: string;
  locale: string;
  writable: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation('budget');
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const fmt = (v: string) => formatMoney(v, currency, locale);
  const over = signOf(line.available) < 0;

  const remove = useMutation({
    mutationFn: () => api.del(`/finance/budgets/limits?month=${month}-15&categoryId=${line.categoryId}&currency=${currency}`),
    onSuccess: onChanged,
  });

  // The edit form replaces the «Editar limite» button, which leaves the page with the focus. The focus goes
  // into the amount field when the form opens, and back to the button when the form closes.
  const rootRef = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (editing) rootRef.current?.querySelector<HTMLInputElement>('form input')?.focus();
    else if (wasEditing.current) {
      const edit = [...(rootRef.current?.querySelectorAll('button') ?? [])].find((b) => b.textContent === t('line.edit'));
      edit?.focus();
    }
    wasEditing.current = editing;
  }, [editing, t]);
  return (
    <div className="budget-line" ref={rootRef}>
      <div className="spread budget-line-head">
        <strong>{line.categoryName}</strong>
        <Badge tone={over ? 'negative' : LEVEL_TONE[line.status]}>{over ? t('exceeded') : t(`level.${line.status}`)}</Badge>
      </div>

      <div className="small budget-line-summary">
        {t('line.spentOfPlanned', { spent: fmt(line.spent), planned: fmt(line.planned) })} ·{' '}
        <span className={over ? 'negative' : 'muted'}>{t('line.available', { amount: fmt(line.available) })}</span> ·{' '}
        {formatPercent(line.usedPercent, locale)}
      </div>
      <Bar
        percent={line.usedPercent}
        level={line.status}
        label={t('line.barLabel', { percent: formatPercent(line.usedPercent, locale) })}
      />
      {hasValue(line.refunded) && (
        <div className="small muted budget-note">{t('line.gross', { gross: fmt(line.grossSpent), refunded: fmt(line.refunded) })}</div>
      )}
      {signOf(line.committed) > 0 && <div className="small muted budget-note">{t('line.committed', { amount: fmt(line.committed) })}</div>}

      <ErrorAlert error={remove.error} />

      {editing ? (
        <LineLimitForm
          line={line}
          currency={currency}
          month={month}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
        />
      ) : (
        <div className="budget-actions">
          {writable && (
            <>
              <Button variant="secondary" className="budget-small-button" onClick={() => setEditing(true)}>
                {t('line.edit')}
              </Button>{' '}
              <Button variant="secondary" className="budget-small-button" disabled={remove.isPending} onClick={() => setAsking(true)}>
                {t('line.remove')}
              </Button>
            </>
          )}
          {asking && (
            <ConfirmDialog
              title={t('removeDialog.title', { category: line.categoryName, currency })}
              confirmLabel={t('removeDialog.confirm')}
              danger
              onCancel={() => setAsking(false)}
              onConfirm={() => {
                setAsking(false);
                remove.mutate();
              }}
            >
              <p>{t('removeDialog.body')}</p>
            </ConfirmDialog>
          )}
        </div>
      )}
    </div>
  );
}

/** Mounted when the edit opens, so it always starts from the limit stored at that moment. */
function LineLimitForm({
  line,
  currency,
  month,
  onCancel,
  onSaved,
}: {
  line: BudgetLineStatus;
  currency: string;
  month: string;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('budget');
  const [storedLimit] = useState(() => amountFieldText(line.planned, currency));
  const [value, setValue] = useState(storedLimit);
  const dirty = useIsDirty([value]);

  const save = useMutation({
    mutationFn: () =>
      api.put('/finance/budgets/limits', {
        month: `${month}-15`,
        categoryId: line.categoryId,
        currency,
        plannedAmount: toApiDecimal(value, amountRule(currency), storedLimit),
      }),
    onSuccess: onSaved,
  });
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <ErrorAlert error={save.error} />
      <form
        className="budget-edit"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="budget-limit-field">
          <MoneyField
            label={t('line.newLimitLabel', { currency })}
            currency={currency}
            value={value}
            onChange={setValue}
            prefilled={storedLimit}
            required
          />
        </div>
        <Button type="submit" busy={save.isPending} busyLabel={t('common:saving')}>
          {t('line.save')}
        </Button>{' '}
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('common:cancel')}
        </Button>
      </form>
    </>
  );
}

function LimitForm({
  month,
  categories,
  currencies,
  defaultCurrency,
  onDone,
}: {
  month: string;
  categories: Category[];
  currencies: string[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('budget');
  const [categoryId, setCategoryId] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [amount, setAmount] = useState('');
  // A first limit may be in a currency the month does not show yet: any account currency is offered.
  const accounts = useQuery<Account[]>({ queryKey: queryKeys.accounts.all, queryFn: () => api.get<Account[]>('/finance/accounts') });

  const save = useMutation({
    mutationFn: () =>
      api.put('/finance/budgets/limits', {
        month: `${month}-15`,
        categoryId,
        currency,
        plannedAmount: toApiDecimal(amount, amountRule(currency)),
      }),
    onSuccess: onDone,
  });

  const dirty = useIsDirty([categoryId, currency, amount]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card budget-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 ref={heading} tabIndex={-1} className="flush">
          {t('form.title')}
        </h2>
        <ErrorAlert error={save.error} />
        <div className="form-row">
          <SelectField label={t('form.category')} value={categoryId} onChange={setCategoryId} required>
            <option value="">{t('form.chooseCategory')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('form.currency')} value={currency} onChange={setCurrency}>
            {[...new Set([...currencies, ...(accounts.data ?? []).map((a) => a.currency)])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          <MoneyField label={t('form.amount')} currency={currency} value={amount} onChange={setAmount} required />
        </div>
        <p className="small muted">{t('form.hint')}</p>
        <Button type="submit" busy={save.isPending} busyLabel={t('common:saving')} disabled={!categoryId}>
          {t('form.submit')}
        </Button>
      </form>
    </>
  );
}
