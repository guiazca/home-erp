import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Me } from '../lib/api';
import type { BenefitReportData } from '../lib/benefits';
import { formatDate, formatMoney } from '../lib/format';
import { DataTable, QueryState, TextField } from '../ui';

/** Relatório mensal de benefícios. Todos os números vêm calculados pela API. */
export function BenefitReport({ me, personId }: { me: Me; personId: string }) {
  const locale = me.household.locale;
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const query = useQuery<BenefitReportData>({
    queryKey: ['benefit-report', month, personId],
    queryFn: () => api.get<BenefitReportData>(`/benefit-cards/report?month=${month}-15${personId ? `&holderPersonId=${personId}` : ''}`),
  });
  const money = (value: string, currency: string) => formatMoney(value, currency, locale);

  return (
    <section className="card" aria-labelledby="benefit-report-title">
      <h2 id="benefit-report-title">Relatório mensal de benefícios</h2>
      <div className="form-row">
        <TextField label="Mês do relatório" type="month" value={month} onChange={(v) => v && setMonth(v)} />
      </div>
      <QueryState query={query}>
        {(r) => (
          <div className="stack">
            {r.cards.length === 0 && <p className="empty small">Sem cartões neste mês.</p>}
            {r.cards.length > 0 && (
              <DataTable
                caption="Movimento de cada cartão no mês"
                rows={r.cards}
                rowKey={(c) => c.id}
                columns={[
                  { header: 'Cartão', cell: (c) => c.name },
                  { header: 'Início', numeric: true, cell: (c) => money(c.openingBalance, c.currency) },
                  { header: 'Carregado', numeric: true, cell: (c) => money(c.topUps, c.currency) },
                  { header: 'Outras entradas', numeric: true, cell: (c) => money(c.otherIn, c.currency) },
                  { header: 'Compras', numeric: true, cell: (c) => money(c.purchases, c.currency) },
                  { header: 'Estornos', numeric: true, cell: (c) => money(c.reversals, c.currency) },
                  { header: 'Fim', numeric: true, cell: (c) => <strong>{money(c.closingBalance, c.currency)}</strong> },
                ]}
              />
            )}
            {r.spendingPower.length > 0 && (
              <div>
                <h3>Poder de compra no fim do mês</h3>
                <p className="small muted">
                  Dinheiro em contas e benefícios lado a lado. <strong>Não é património líquido:</strong> não desconta dívidas e
                  os benefícios só servem para certas compras.
                  {personId ? ' Com o filtro por pessoa, as contas partilhadas ficam de fora.' : ''}
                </p>
                <DataTable
                  caption="Poder de compra por moeda"
                  rows={r.spendingPower}
                  rowKey={(p) => p.currency}
                  columns={[
                    { header: 'Moeda', cell: (p) => p.currency },
                    { header: 'Dinheiro', numeric: true, cell: (p) => money(p.money, p.currency) },
                    { header: 'Benefícios', numeric: true, cell: (p) => money(p.benefits, p.currency) },
                    { header: 'Poder de compra', numeric: true, cell: (p) => money(p.total, p.currency) },
                  ]}
                />
              </div>
            )}
            {r.topUps.length > 0 && (
              <div>
                <h3>Carregamentos do mês</h3>
                <DataTable
                  caption="Histórico de carregamentos do mês"
                  rows={r.topUps}
                  rowKey={(t) => t.transactionId}
                  columns={[
                    { header: 'Data', cell: (t) => formatDate(t.date, locale) },
                    { header: 'Cartão', cell: (t) => t.cardName },
                    { header: 'Descrição', cell: (t) => t.description },
                    { header: 'Valor', numeric: true, cell: (t) => money(t.amount, t.currency) },
                  ]}
                />
              </div>
            )}
            {r.byCategory.length > 0 && (
              <div>
                <h3>Despesas pagas com benefícios, por categoria</h3>
                <DataTable
                  caption="Despesas por categoria"
                  rows={r.byCategory}
                  rowKey={(c) => `${c.categoryId}-${c.currency}`}
                  columns={[
                    { header: 'Categoria', cell: (c) => c.name },
                    { header: 'Valor', numeric: true, cell: (c) => money(c.amount, c.currency) },
                  ]}
                />
              </div>
            )}
          </div>
        )}
      </QueryState>
    </section>
  );
}
