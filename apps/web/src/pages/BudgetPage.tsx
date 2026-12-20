import { ConfirmDialog, DecimalInput, ErrorAlert, QueryState, UnsavedChangesGuard, useIsDirty } from '../ui';
import { canWrite } from '../lib/permissions';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  type BudgetCurrencyStatus,
  type BudgetLevel,
  type BudgetLineStatus,
  type BudgetStatus,
  type Category,
  type Me,
} from '../lib/api';
import { currentMonth, formatMoney, formatPercent } from '../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../lib/amount';
import { hasValue } from '../lib/refunds';

/**
 * Orçamentos mensais.
 *
 * Um limite por categoria, mês e moeda. EUR e BRL nunca se somam: cada moeda
 * tem a sua secção. O gasto e as percentagens vêm do servidor (sem regras
 * financeiras aqui). O estado nunca é comunicado só por cor: há rótulo e barra.
 */

const LEVEL: Record<BudgetLevel, { label: string; badge: string; color: string }> = {
  OK: { label: 'Dentro do limite', badge: 'badge--positive', color: 'var(--color-positive)' },
  NEAR: { label: 'Perto do limite (80%)', badge: 'badge--warning', color: 'var(--color-warning)' },
  OVER: { label: 'Limite atingido', badge: 'badge--negative', color: 'var(--color-negative)' },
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
  const writable = canWrite(me);
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(currentMonth());
  const [adding, setAdding] = useState(false);

  const budget = useQuery<BudgetStatus>({
    queryKey: ['budget', month],
    queryFn: () => api.get<BudgetStatus>(`/budgets/status?month=${month}-15`),
  });
  const status = budget.data;
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories/flat'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['budget'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const expenseCategories = (categories ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);
  const currencies = [...new Set([me.household.baseCurrency, ...(status?.currencies ?? [])])];

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Orçamentos</h1>
          <p className="muted small" style={{ margin: 0 }}>
            Limite mensal de despesas por categoria e moeda. Conta o que foi efetivamente gasto.
          </p>
        </div>
        {writable && <button onClick={() => setAdding(!adding)}>{adding ? 'Cancelar' : 'Novo limite'}</button>}
      </div>

      <div className="row" style={{ marginBottom: 'var(--space-4)', flexWrap: 'wrap' }}>
        <button className="secondary" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Mês anterior">
          ‹
        </button>
        <strong style={{ minWidth: 150, textAlign: 'center' }}>
          {monthLabel(month, locale)}
        </strong>
        <button className="secondary" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Mês seguinte">
          ›
        </button>
        <input
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          aria-label="Escolher mês"
          style={{ width: 'auto' }}
        />
        {month !== currentMonth() && (
          <button className="secondary" onClick={() => setMonth(currentMonth())}>
            Mês atual
          </button>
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
          <p>Sem limites nem despesas neste mês.</p>
          <p className="small">Use «Novo limite» para definir quanto quer gastar por categoria.</p>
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
  const width = Math.max(0, Math.min(Number(percent), 100));
  return (
    <div
      role="img"
      aria-label={label}
      style={{ height: 8, borderRadius: 4, background: 'var(--color-surface-sunken)', overflow: 'hidden', position: 'relative' }}
    >
      <div style={{ width: `${width}%`, height: '100%', background: LEVEL[level].color }} />
      {/* marca dos 80% */}
      <div style={{ position: 'absolute', left: '80%', top: 0, bottom: 0, width: 1, background: 'var(--color-border)' }} />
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
  const t = data.totals;
  const hasLimits = data.lines.length > 0;
  const fmt = (v: string) => formatMoney(v, data.currency, locale);

  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>{data.currency}</h2>

      <div className="grid grid--stats">
        <div>
          <div className="stat__label">Orçamentado</div>
          <div className="stat__value">{fmt(t.planned)}</div>
        </div>
        <div>
          <div className="stat__label">Gasto</div>
          <div className="stat__value">{fmt(hasLimits ? t.spent : t.totalSpent)}</div>
        </div>
        <div>
          <div className="stat__label">Disponível</div>
          <div className={`stat__value ${Number(t.available) < 0 ? 'negative' : 'positive'}`}>{fmt(t.available)}</div>
        </div>
      </div>

      {hasLimits && (
        <div style={{ marginTop: 'var(--space-3)' }}>
          <div className="row" style={{ gap: 'var(--space-2)', marginBottom: 4 }}>
            <span className={`badge ${LEVEL[t.status].badge}`}>{LEVEL[t.status].label}</span>
            <span className="small muted">{formatPercent(t.usedPercent, locale)} do total orçamentado</span>
          </div>
          <Bar percent={t.usedPercent} level={t.status} label={`${formatPercent(t.usedPercent, locale)} do total usado`} />
        </div>
      )}

      {hasValue(t.totalRefunded) && (
        <p className="small" style={{ marginBottom: 0 }}>
          No mês: gasto bruto {fmt(t.totalGross)} · reembolsos {fmt(t.totalRefunded)} · gasto líquido {fmt(t.totalSpent)}
        </p>
      )}

      {Number(t.unbudgetedSpend) !== 0 && (
        <p className="small" style={{ marginBottom: 0 }}>
          Gasto em categorias sem limite: <strong className="negative">{fmt(t.unbudgetedSpend)}</strong>
          {hasLimits && <> · total do mês: {fmt(t.totalSpent)}</>}
        </p>
      )}

      <div className="stack" style={{ marginTop: 'var(--space-4)' }}>
        {data.lines.map((line) => (
          <LineCard
            key={line.categoryId}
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
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [storedLimit] = useState(() => amountFieldText(line.planned, currency));
  const [value, setValue] = useState(storedLimit);
  const fmt = (v: string) => formatMoney(v, currency, locale);
  const level = LEVEL[line.status];
  const over = Number(line.available) < 0;

  const save = useMutation({
    mutationFn: () =>
      api.put('/budgets/limits', { month: `${month}-15`, categoryId: line.categoryId, currency, plannedAmount: toApiDecimal(value, amountRule(currency), storedLimit) }),
    onSuccess: () => {
      setEditing(false);
      onChanged();
    },
  });
  const remove = useMutation({
    mutationFn: () =>
      api.del(`/budgets/limits?month=${month}-15&categoryId=${line.categoryId}&currency=${currency}`),
    onSuccess: onChanged,
  });
  const problem = (save.error ?? remove.error) instanceof ApiError ? ((save.error ?? remove.error) as ApiError).problem : null;

  const dirty = useIsDirty([value]);
  return (
    <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-3)' }}>
      <div className="spread" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <strong>{line.categoryName}</strong>
        <span className={`badge ${level.badge}`}>{over ? 'Excedido' : level.label}</span>
      </div>

      <div className="small" style={{ margin: '4px 0' }}>
        {fmt(line.spent)} de {fmt(line.planned)} · <span className={over ? 'negative' : 'muted'}>disponível {fmt(line.available)}</span> · {formatPercent(line.usedPercent, locale)}
      </div>
      <Bar percent={line.usedPercent} level={line.status} label={`${formatPercent(line.usedPercent, locale)} usado`} />
      {hasValue(line.refunded) && (
        <div className="small muted" style={{ marginTop: 4 }}>
          Gasto bruto {fmt(line.grossSpent)} · reembolsos {fmt(line.refunded)} · conta o líquido
        </div>
      )}
      {Number(line.committed) > 0 && (
        <div className="small muted" style={{ marginTop: 4 }}>
          Ainda esperado este mês: {fmt(line.committed)} (não conta para os alertas)
        </div>
      )}

      {problem && (
        <div className="alert alert--error" role="alert" style={{ marginTop: 'var(--space-2)' }}>
          {problem.detail ?? problem.title}
        </div>
      )}

      {editing ? (
        <>
          <UnsavedChangesGuard dirty={dirty} />
        <form
          style={{ marginTop: 'var(--space-2)' }}
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="field" style={{ maxWidth: 200 }}>
            <label htmlFor={`lim-${line.categoryId}-${currency}`}>Novo limite ({currency})</label>
            <DecimalInput
              id={`lim-${line.categoryId}-${currency}`}
              value={value}
              onChange={setValue}
              rule={amountRule(currency)}
              prefilled={storedLimit}
              required
            />
          </div>
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? 'A guardar…' : 'Guardar'}
          </button>{' '}
          <button type="button" className="secondary" onClick={() => setEditing(false)}>
            Cancelar
          </button>
        </form>
        </>
      ) : (
        <div style={{ marginTop: 'var(--space-2)' }}>
          {writable && (
            <>
              <button className="secondary" style={{ padding: '2px 8px' }} onClick={() => setEditing(true)}>
                Editar limite
              </button>{' '}
              <button
                className="secondary"
                style={{ padding: '2px 8px' }}
                disabled={remove.isPending}
                onClick={() => setAsking(true)}
              >
                Eliminar limite
              </button>
            </>
          )}
          {asking && (
            <ConfirmDialog
              title={`Eliminar o limite de "${line.categoryName}" (${currency})?`}
              confirmLabel="Eliminar"
              danger
              onCancel={() => setAsking(false)}
              onConfirm={() => {
                setAsking(false);
                remove.mutate();
              }}
            >
              <p>As despesas registadas não são alteradas; apenas deixa de haver limite para esta categoria neste mês.</p>
            </ConfirmDialog>
          )}
        </div>
      )}
    </div>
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
  const [categoryId, setCategoryId] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [amount, setAmount] = useState('');

  const save = useMutation({
    mutationFn: () => api.put('/budgets/limits', { month: `${month}-15`, categoryId, currency, plannedAmount: toApiDecimal(amount, amountRule(currency)) }),
    onSuccess: onDone,
  });
  const error = save.error instanceof ApiError ? save.error.problem : null;

  const dirty = useIsDirty([categoryId, currency, amount]);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card"
      style={{ marginBottom: 'var(--space-5)' }}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Novo limite mensal</h2>
      {error && (
        <div className="alert alert--error" role="alert">
          {error.detail ?? error.title}
        </div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="bl-cat">Categoria de despesa</label>
          <select id="bl-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
            <option value="">Escolher…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="bl-cur">Moeda</label>
          <select id="bl-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([...currencies, 'EUR', 'BRL'])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="bl-amt">Limite</label>
          <DecimalInput
            id="bl-amt"
            value={amount}
            onChange={setAmount}
            rule={amountRule(currency)}
            placeholder="0,00"
            required
          />
        </div>
      </div>
      <p className="small muted">
        Se a categoria já tiver limite neste mês e moeda, o valor é atualizado. Cada moeda tem o seu limite: nunca se somam.
      </p>
      <button type="submit" disabled={save.isPending || !categoryId}>
        {save.isPending ? 'A guardar…' : 'Guardar limite'}
      </button>
    </form>
    </>
  );
}
