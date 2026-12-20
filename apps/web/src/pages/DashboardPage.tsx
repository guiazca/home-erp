import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, type DashboardSummary, type Me } from '../lib/api';
import { STATEMENT_STATUS_LABELS, formatDateShort,formatMoney, isNegative } from '../lib/format';
import { hasValue } from '../lib/refunds';
import { QueryState } from '../ui';

/** The same commitments the calendar lists (D14). */
const UPCOMING_LABELS: Record<string, string> = {
  CARD_STATEMENT: 'Fatura de cartão',
  INSTALLMENT: 'Parcela',
  BILL: 'Fatura de serviço',
  RECURRING: 'Recorrente',
  MANUAL: 'Evento',
};

/**
 * Cada componente responde a uma pergunta financeira concreta.
 * Se não responder a nenhuma, não entra. Ver secção 20 do estudo financeiro.
 */
export function DashboardPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const summary = useQuery<DashboardSummary>({
    queryKey: ['dashboard'],
    queryFn: () => api.get<DashboardSummary>('/dashboard/summary'),
  });

  const { data } = summary;
  if (!data) return <QueryState query={summary}>{() => null}</QueryState>;

  const currencies = Object.keys(data.balancesByCurrency);
  const hasData = data.accounts.length > 0;
  const months = data.month.byCurrency.length
    ? data.month.byCurrency
    : [{ ...data.month, currency: data.baseCurrency }];

  return (
    <>
      <div className="page-header">
        <h1>Dashboard</h1>
        <span className="muted small">
          {formatDateShort(data.period.from, locale)} — {formatDateShort(data.period.to, locale)}
        </span>
      </div>

      {!hasData && (
        <div className="card empty">
          <p>Ainda não há contas.</p>
          <p className="small">Comece por criar uma conta em “Contas”.</p>
        </div>
      )}

      {hasData && (
        <div className="stack">
          {/* Quanto temos? — por moeda, nunca somadas entre si */}
          <section className="grid grid--stats">
            {currencies.map((currency) => (
              <div className="card" key={currency}>
                <div className="stat__label">Saldo total {currencies.length > 1 ? currency : ''}</div>
                <div className="stat__value">
                  {formatMoney(data.balancesByCurrency[currency]!, currency, locale)}
                </div>
                <div className="stat__hint">Contas de ativo</div>
              </div>
            ))}

            {/* Benefícios: valor de uso condicionado, à parte do dinheiro. */}
            {Object.entries(data.benefitsByCurrency ?? {}).map(([currency, total]) => (
              <div className="card" key={`benefit-${currency}`}>
                <div className="stat__label">Cartões alimentação {currency}</div>
                <div className="stat__value">{formatMoney(total, currency, locale)}</div>
                <div className="stat__hint">
                  <Link to="/beneficios">Não incluído no saldo</Link>
                </div>
              </div>
            ))}

            {/* O mês, um total por moeda: EUR e BRL nunca se somam. */}
            {months.map((month) => {
              const suffix = months.length > 1 ? ` ${month.currency}` : '';
              return (
                <Fragment key={month.currency}>
                  <div className="card">
                    <div className="stat__label">Receitas do mês{suffix}</div>
                    <div className="stat__value positive">
                      {formatMoney(month.income, month.currency, locale)}
                    </div>
                  </div>

                  <div className="card">
                    <div className="stat__label">Despesas do mês{suffix}</div>
                    <div className="stat__value negative">
                      {formatMoney(month.expense, month.currency, locale)}
                    </div>
                    <div className="stat__hint">
                      {hasValue(month.refunds)
                        ? `Brutas ${formatMoney(month.grossExpense, month.currency, locale)} · reembolsos ${formatMoney(month.refunds, month.currency, locale)}`
                        : 'Transferências não contam'}
                    </div>
                  </div>

                  <div className="card">
                    <div className="stat__label">Resultado do mês{suffix}</div>
                    <div className={`stat__value ${isNegative(month.net) ? 'negative' : 'positive'}`}>
                      {formatMoney(month.net, month.currency, locale)}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </section>

          <div className="grid grid--two">
            {/* Quanto está comprometido? */}
            <section className="card">
              <div className="spread" style={{ marginBottom: 'var(--space-3)' }}>
                <h2 style={{ margin: 0 }}>Próximos 30 dias</h2>
                {Object.entries(data.upcoming.totalByCurrency).map(([currency, total]) => (
                  <span key={currency} className="badge badge--warning">
                    {formatMoney(total, currency, locale)}
                  </span>
                ))}
              </div>

              {Boolean(data.upcoming.withoutAmount) && (
                <p className="small muted">{data.upcoming.withoutAmount} sem valor conhecido, fora do total.</p>
              )}
              {data.upcoming.items.length === 0 ? (
                <p className="empty small">Nada comprometido nos próximos 30 dias.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Vencimento</th>
                        <th>Compromisso</th>
                        <th className="num">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.upcoming.items.slice(0, 10).map((item, index) => (
                        <tr key={`${item.kind}-${item.label}-${index}`}>
                          <td className="muted">{formatDateShort(item.dueDate, locale)}</td>
                          <td>
                            {item.label}{' '}
                            <span className="badge badge--neutral">
                              {item.kind === 'INSTALLMENT' && item.includedInStatement
                                ? 'Parcela · já na fatura'
                                : (UPCOMING_LABELS[item.kind] ?? item.kind)}
                            </span>
                          </td>
                          <td className="num">
                            {item.amount && item.currency ? formatMoney(item.amount, item.currency, locale) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.upcoming.items.length > 10 && (
                    <p className="small muted">
                      Mais {data.upcoming.items.length - 10} compromisso(s) não mostrados, mas incluídos no total. Veja o{' '}
                      <Link to="/calendario">calendário</Link>.
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Onde gastámos? */}
            <section className="card">
              <h2>Maiores categorias do mês</h2>
              {data.topCategories.length === 0 ? (
                <p className="empty small">Sem despesas este mês.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <tbody>
                      {data.topCategories.map((category) => (
                        <tr key={`${category.categoryId}-${category.currency}`}>
                          <td>{category.name}</td>
                          <td className="num">
                            {formatMoney(category.amount, category.currency, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* Quanto devemos nos cartões? */}
          {data.cards.length > 0 && (
            <section className="card">
              <h2>Cartões</h2>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Cartão</th>
                      <th>Fecho</th>
                      <th>Vencimento</th>
                      <th className="num">Fatura</th>
                      <th className="num">Em aberto</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cards.map((card) => (
                      <tr key={card.id}>
                        <td>{card.name}</td>
                        <td className="muted">
                          {card.currentStatement
                            ? formatDateShort(card.currentStatement.closingDate, locale)
                            : '—'}
                        </td>
                        <td className="muted">
                          {card.currentStatement
                            ? formatDateShort(card.currentStatement.dueDate, locale)
                            : '—'}
                        </td>
                        <td className="num">
                          {card.currentStatement
                            ? formatMoney(card.currentStatement.total, card.currency, locale)
                            : '—'}
                        </td>
                        <td className="num">
                          {card.currentStatement && Number(card.currentStatement.creditApplied) > 0 && (
                            <div className="small muted">
                              Saldo a favor usado: {formatMoney(card.currentStatement.creditApplied, card.currency, locale)}
                            </div>
                          )}
                          {Number(card.owed) > 0 ? (
                            <>
                              {formatMoney(card.owed, card.currency, locale)}
                              {Number(card.overdue) > 0 && (
                                <div className="small negative">
                                  Vencido: {formatMoney(card.overdue, card.currency, locale)} ({card.overdueCount}{' '}
                                  {card.overdueCount === 1 ? 'fatura' : 'faturas'})
                                </div>
                              )}
                            </>
                          ) : (
                            formatMoney('0', card.currency, locale)
                          )}
                        </td>
                        <td>
                          {card.currentStatement && (
                            <span
                              className={`badge ${
                                card.currentStatement.status === 'PAID'
                                  ? 'badge--positive'
                                  : card.currentStatement.status === 'PARTIALLY_PAID'
                                    ? 'badge--warning'
                                    : card.currentStatement.status === 'OVERDUE'
                                      ? 'badge--negative'
                                      : 'badge--neutral'
                              }`}
                            >
                              {STATEMENT_STATUS_LABELS[card.currentStatement.status] ??
                                card.currentStatement.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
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
