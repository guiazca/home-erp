import { useQuery } from '@tanstack/react-query';
import { api, type ConsumptionBill, type ConsumptionSeries } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import { QueryState } from '../ui';

/**
 * Consumo normalizado por dia de um fornecedor (issue #285).
 *
 * Mostra quanto se consumiu por dia, não só o total de cada fatura, e se a leitura
 * era real ou estimada. Uma variação só é dita quando as duas leituras são reais.
 * Os valores vêm da API; a interface só os formata e não calcula nenhum total.
 */

const READING: Record<string, string> = { ACTUAL: 'Real', ESTIMATED: 'Estimada' };
const readingLabel = (kind: string | null) => READING[kind ?? ''] ?? 'Desconhecida';

/** Quantidade com separador decimal do locale, sem arredondar para além de 3 casas. */
function quantity(value: string, locale: string): string {
  return Number(value).toLocaleString(locale, { maximumFractionDigits: 3, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
}

function percent(value: string, locale: string): string {
  return `${Number(value).toLocaleString(locale, { maximumFractionDigits: 1, signDisplay: 'exceptZero' })} %`;
}

export function ConsumptionPanel({ providerId, locale }: { providerId: string; locale: string }) {
  const series = useQuery<ConsumptionSeries>({
    queryKey: ['bill-consumption', providerId],
    queryFn: () => api.get<ConsumptionSeries>(`/bills/consumption/${providerId}`),
  });

  if (!series.data) return <QueryState query={series}>{() => null}</QueryState>;
  const data = series.data;
  if (data.bills.length === 0) return null;

  const byId = new Map<string, ConsumptionBill>(data.bills.map((b) => [b.id, b]));
  const periodOf = (id: string) => {
    const b = byId.get(id);
    return b ? formatDate(b.periodEnd, locale) : '—';
  };

  return (
    <section style={{ marginTop: 'var(--space-6)' }} aria-labelledby="consumption-title">
      <h2 id="consumption-title">Consumo por dia</h2>
      <p className="small muted">
        Cada fatura é dividida pelos dias do seu período, para que períodos de comprimentos diferentes
        se comparem. Uma variação só se conclui com duas leituras reais; leituras estimadas ou
        desconhecidas mostram os números, sem conclusão.
      </p>
      {data.truncated && (
        <div className="alert alert--warning" role="status">
          Mostram-se só as faturas mais antigas do limite de leitura. O histórico completo não couber aqui fica por ver.
        </div>
      )}

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Período</th>
              <th className="num">Dias</th>
              <th className="num">Consumo</th>
              <th className="num">Consumo por dia</th>
              <th>Leitura</th>
              <th className="num">Impostos</th>
              <th className="num">Preço líquido / unid.</th>
            </tr>
          </thead>
          <tbody>
            {data.bills.map((b) => (
              <tr key={b.id}>
                <td>
                  {formatDate(b.periodStart, locale)} → {formatDate(b.periodEnd, locale)}
                </td>
                <td className="num">{b.periodDays}</td>
                <td className="num">{b.consumption ? `${quantity(b.consumption, locale)} ${b.unit ?? ''}` : '—'}</td>
                <td className="num">
                  {b.dailyConsumption ? `${quantity(b.dailyConsumption, locale)} ${b.unit ?? ''}` : '—'}
                </td>
                <td>
                  <span className={`badge ${b.readingKind === 'ACTUAL' ? 'badge--positive' : 'badge--warning'}`}>
                    {readingLabel(b.readingKind)}
                  </span>
                </td>
                <td className="num">{b.taxAmount ? formatMoney(b.taxAmount, b.currency, locale) : '—'}</td>
                <td className="num">
                  {b.unitPriceNet ? formatMoney(b.unitPriceNet, b.currency, locale) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.comparisons.length > 0 && (
        <>
          <h3 style={{ marginTop: 'var(--space-4)' }}>Variação do consumo por dia</h3>
          <ul className="stack small">
            {data.comparisons.map((c) => (
              <li key={`${c.fromBillId}-${c.toBillId}`}>
                {periodOf(c.fromBillId)} → {periodOf(c.toBillId)}:{' '}
                {c.conclusive && c.dailyChangePercent !== null
                  ? `${percent(c.dailyChangePercent, locale)} por dia`
                  : c.reason}
              </li>
            ))}
          </ul>
        </>
      )}

      {data.years.length > 0 && (
        <>
          <h3 style={{ marginTop: 'var(--space-4)' }}>Totais por ano</h3>
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ano</th>
                  <th>Unidade</th>
                  <th className="num">Faturas</th>
                  <th className="num">Dias cobertos</th>
                  <th className="num">Consumo</th>
                  <th className="num">Total</th>
                  <th className="num">Reais / estimadas / desconhecidas</th>
                </tr>
              </thead>
              <tbody>
                {data.years.map((y) => (
                  <tr key={`${y.year}-${y.unit ?? ''}`}>
                    <td>{y.year}</td>
                    <td>{y.unit ?? '—'}</td>
                    <td className="num">{y.bills}</td>
                    <td className="num">
                      {y.coveredDays}
                      {y.coveredDays < 365 && <span className="small muted"> (parcial)</span>}
                    </td>
                    <td className="num">{y.consumption ? quantity(y.consumption, locale) : '—'}</td>
                    <td className="num">{formatMoney(y.amount, data.bills[0]?.currency ?? 'EUR', locale)}</td>
                    <td className="num">
                      {y.actualBills} / {y.estimatedBills} / {y.unknownBills}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
