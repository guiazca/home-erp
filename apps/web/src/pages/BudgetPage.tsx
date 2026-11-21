import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  type BudgetStatus,
  type Category,
  type Me,
} from '../lib/api';
import { formatMoney, dec } from '../lib/format';

/**
 * Orçamento mensal.
 *
 * A coluna que interessa é **comprometido**: o que já está prometido e ainda não
 * saiu. Sem ela, uma categoria com a renda por pagar parece ter o orçamento todo
 * livre no dia 1.
 *
 * O estado nunca é comunicado só por cor — cada linha tem rótulo e barra.
 */

const STATUS: Record<string, { label: string; className: string }> = {
  OK: { label: 'Dentro', className: 'badge--positive' },
  TIGHT: { label: 'No limite', className: 'badge--warning' },
  OVER: { label: 'Excedido', className: 'badge--negative' },
};

function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function BudgetPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(currentMonth());
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});

  const { data: status, isLoading } = useQuery<BudgetStatus>({
    queryKey: ['budget', month],
    queryFn: () => api.get<BudgetStatus>(`/budgets/status?month=${month}-15`),
  });

  const { data: categories } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories/flat'),
  });

  // Ao entrar em edição, parte do que já está definido.
  useEffect(() => {
    if (editing && status) {
      const initial: Record<string, string> = {};
      for (const line of status.lines) {
        initial[line.categoryId] = Number(line.planned).toFixed(2);
      }
      setDraft(initial);
    }
  }, [editing, status]);

  const save = useMutation({
    mutationFn: () =>
      api.post('/budgets', {
        month: `${month}-15`,
        currency: me.household.baseCurrency,
        lines: Object.entries(draft)
          .filter(([, value]) => value && Number(value) > 0)
          .map(([categoryId, plannedAmount]) => ({ categoryId, plannedAmount: dec(plannedAmount) })),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['budget'] });
      setEditing(false);
    },
  });

  const expenseCategories = (categories ?? []).filter(
    (c) => c.type === 'EXPENSE' && c.parentId,
  );
  const error = save.error instanceof ApiError ? save.error.problem : null;

  if (isLoading) return <div className="empty">A carregar…</div>;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Orçamento</h1>
          <p className="muted small" style={{ margin: 0 }}>
            Comprometido é o que já está prometido e ainda não saiu.
          </p>
        </div>
        <div className="row">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Mês do orçamento"
            style={{ width: 'auto' }}
          />
          <button onClick={() => setEditing(!editing)}>
            {editing ? 'Cancelar' : status?.exists ? 'Editar' : 'Definir orçamento'}
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert--error" role="alert">
          {error.detail ?? error.title}
        </div>
      )}

      {editing ? (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <h2>Planeado por categoria</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            Deixar a zero ou vazio remove a categoria do orçamento.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Categoria</th>
                  <th className="num">Planeado</th>
                </tr>
              </thead>
              <tbody>
                {expenseCategories.map((category) => (
                  <tr key={category.id}>
                    <td>{category.path}</td>
                    <td className="num">
                      <input
                        value={draft[category.id] ?? ''}
                        onChange={(e) =>
                          setDraft({ ...draft, [category.id]: e.target.value })
                        }
                        inputMode="decimal"
                        pattern="\d*([.,]\d{1,2})?"
                        placeholder="0.00"
                        aria-label={`Planeado para ${category.path}`}
                        style={{ maxWidth: 120, textAlign: 'right' }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="submit" disabled={save.isPending} style={{ marginTop: 'var(--space-4)' }}>
            {save.isPending ? 'A guardar…' : 'Guardar orçamento'}
          </button>
        </form>
      ) : !status?.exists ? (
        <div className="card empty">
          <p>Sem orçamento definido para este mês.</p>
          <p className="small">
            Um orçamento com a coluna comprometido mostra o que já está prometido, não
            apenas o que já saiu.
          </p>
        </div>
      ) : (
        <div className="stack">
          <section className="grid grid--stats">
            <div className="card">
              <div className="stat__label">Planeado</div>
              <div className="stat__value">
                {formatMoney(status.totals.planned, status.currency, locale)}
              </div>
            </div>
            <div className="card">
              <div className="stat__label">Realizado</div>
              <div className="stat__value">
                {formatMoney(status.totals.spent, status.currency, locale)}
              </div>
            </div>
            <div className="card">
              <div className="stat__label">Comprometido</div>
              <div className="stat__value">
                {formatMoney(status.totals.committed, status.currency, locale)}
              </div>
              <div className="stat__hint">Ainda por sair</div>
            </div>
            <div className="card">
              <div className="stat__label">Disponível</div>
              <div
                className={`stat__value ${
                  Number(status.totals.available) < 0 ? 'negative' : 'positive'
                }`}
              >
                {formatMoney(status.totals.available, status.currency, locale)}
              </div>
            </div>
          </section>

          <section className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Categoria</th>
                    <th className="num">Planeado</th>
                    <th className="num">Realizado</th>
                    <th className="num">Comprometido</th>
                    <th className="num">Disponível</th>
                    <th>Uso</th>
                  </tr>
                </thead>
                <tbody>
                  {status.lines.map((line) => {
                    const badge = STATUS[line.status] ?? STATUS.OK!;
                    const percent = Math.min(Number(line.usedPercent), 100);
                    return (
                      <tr key={line.categoryId}>
                        <td>{line.categoryName}</td>
                        <td className="num">
                          {formatMoney(line.planned, status.currency, locale)}
                        </td>
                        <td className="num">
                          {formatMoney(line.spent, status.currency, locale)}
                        </td>
                        <td className="num muted">
                          {formatMoney(line.committed, status.currency, locale)}
                        </td>
                        <td
                          className={`num ${Number(line.available) < 0 ? 'negative' : ''}`}
                        >
                          {formatMoney(line.available, status.currency, locale)}
                        </td>
                        <td style={{ minWidth: 160 }}>
                          <div className="row" style={{ gap: 'var(--space-2)' }}>
                            <span className={`badge ${badge.className}`}>{badge.label}</span>
                            <span className="small muted">{line.usedPercent}%</span>
                          </div>
                          <div
                            role="img"
                            aria-label={`${line.usedPercent}% usado`}
                            style={{
                              marginTop: 4,
                              height: 4,
                              borderRadius: 2,
                              background: 'var(--color-surface-sunken)',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${percent}%`,
                                height: '100%',
                                background:
                                  line.status === 'OVER'
                                    ? 'var(--color-negative)'
                                    : line.status === 'TIGHT'
                                      ? 'var(--color-warning)'
                                      : 'var(--color-positive)',
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {(Number(status.totals.unbudgetedSpend) > 0 ||
            Number(status.totals.committedInstallments) > 0) && (
            <section className="card">
              <h2>Fora do orçamento</h2>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {Number(status.totals.unbudgetedSpend) > 0 && (
                      <tr>
                        <td>
                          Gasto em categorias não orçamentadas
                          <div className="small muted">
                            É o número que explica um mês estourado com todas as linhas
                            aparentemente dentro.
                          </div>
                        </td>
                        <td className="num negative">
                          {formatMoney(status.totals.unbudgetedSpend, status.currency, locale)}
                        </td>
                      </tr>
                    )}
                    {Number(status.totals.committedInstallments) > 0 && (
                      <tr>
                        <td>
                          Parcelas com vencimento neste mês
                          <div className="small muted">
                            Ainda sem categoria própria; contam para o comprometido total.
                          </div>
                        </td>
                        <td className="num">
                          {formatMoney(
                            status.totals.committedInstallments,
                            status.currency,
                            locale,
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
