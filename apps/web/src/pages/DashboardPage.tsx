import { useQuery } from '@tanstack/react-query';
import { api, type DashboardSummary, type Me } from '../lib/api';
import { formatDateShort, formatMoney, isNegative } from '../lib/format';

/**
 * Cada componente responde a uma pergunta financeira concreta.
 * Se não responder a nenhuma, não entra. Ver secção 20 do estudo financeiro.
 */
export function DashboardPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const { data, isLoading } = useQuery<DashboardSummary>({
    queryKey: ['dashboard'],
    queryFn: () => api.get<DashboardSummary>('/dashboard/summary'),
  });

  if (isLoading || !data) return <div className="empty">A carregar…</div>;

  const currencies = Object.keys(data.balancesByCurrency);
  const hasData = data.accounts.length > 0;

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

            <div className="card">
              <div className="stat__label">Receitas do mês</div>
              <div className="stat__value positive">
                {formatMoney(data.month.income, data.baseCurrency, locale)}
              </div>
            </div>

            <div className="card">
              <div className="stat__label">Despesas do mês</div>
              <div className="stat__value negative">
                {formatMoney(data.month.expense, data.baseCurrency, locale)}
              </div>
              <div className="stat__hint">Transferências não contam</div>
            </div>

            <div className="card">
              <div className="stat__label">Resultado do mês</div>
              <div className={`stat__value ${isNegative(data.month.net) ? 'negative' : 'positive'}`}>
                {formatMoney(data.month.net, data.baseCurrency, locale)}
              </div>
            </div>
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
                              {item.kind === 'INSTALLMENT'
                                ? 'Parcela'
                                : item.kind === 'CARD_STATEMENT'
                                  ? 'Fatura'
                                  : 'Recorrente'}
                            </span>
                          </td>
                          <td className="num">
                            {item.amount ? formatMoney(item.amount, item.currency, locale) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
                          {card.currentStatement
                            ? formatMoney(card.currentStatement.outstanding, card.currency, locale)
                            : '—'}
                        </td>
                        <td>
                          {card.currentStatement && (
                            <span
                              className={`badge ${
                                card.currentStatement.status === 'PAID'
                                  ? 'badge--positive'
                                  : 'badge--warning'
                              }`}
                            >
                              {card.currentStatement.status === 'PAID' ? 'Paga' : 'Em aberto'}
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
