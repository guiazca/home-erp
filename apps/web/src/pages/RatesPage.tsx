import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Me, type ReportingRate } from '../lib/api';
import { todayIso } from '../lib/format';

/**
 * Taxas de câmbio manuais, usadas SÓ para converter valores nos relatórios.
 * Não são a taxa efetiva de uma transferência Brasil–Portugal. Os registos
 * não se editam: uma correção é uma nova taxa para a mesma data.
 */
export function RatesPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const { data: rates, isLoading } = useQuery<ReportingRate[]>({
    queryKey: ['exchange-rates'],
    queryFn: () => api.get<ReportingRate[]>('/exchange-rates'),
  });

  const [fromCurrency, setFrom] = useState('BRL');
  const [toCurrency, setTo] = useState(me.household.baseCurrency);
  const [rate, setRate] = useState('');
  const [referenceDate, setDate] = useState(todayIso());
  const [source, setSource] = useState('');

  const create = useMutation({
    mutationFn: () => api.post('/exchange-rates', { fromCurrency, toCurrency, rate, referenceDate, source }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exchange-rates'] });
      void queryClient.invalidateQueries({ queryKey: ['report-monthly'] });
      setRate('');
      setSource('');
    },
  });
  const error = create.error instanceof ApiError ? create.error.problem : null;

  return (
    <>
      <h1>Taxas de câmbio (relatórios)</h1>
      <p className="muted small">
        Usadas apenas para converter valores nos relatórios, nunca para registar uma operação de câmbio. Uma taxa
        serve movimentos até 31 dias depois da sua data. Sem taxa, os valores ficam por converter.
      </p>
      {error && (
        <div className="alert alert--error" role="alert">
          {error.detail ?? error.title}
        </div>
      )}
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="form-row">
          <div className="field">
            <label htmlFor="rate-from">De</label>
            <input id="rate-from" value={fromCurrency} maxLength={3} onChange={(e) => setFrom(e.target.value.toUpperCase())} required />
          </div>
          <div className="field">
            <label htmlFor="rate-to">Para</label>
            <input id="rate-to" value={toCurrency} maxLength={3} onChange={(e) => setTo(e.target.value.toUpperCase())} required />
          </div>
          <div className="field">
            <label htmlFor="rate-value">Taxa (1 {fromCurrency} = ? {toCurrency})</label>
            <input id="rate-value" value={rate} inputMode="decimal" placeholder="0.1650" onChange={(e) => setRate(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="rate-date">Data de referência</label>
            <input id="rate-date" type="date" value={referenceDate} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="rate-source">Fonte</label>
            <input id="rate-source" value={source} placeholder="Onde consultou a taxa" onChange={(e) => setSource(e.target.value)} required minLength={3} />
          </div>
        </div>
        <button type="submit" disabled={create.isPending}>
          Registar taxa
        </button>
      </form>

      {isLoading ? (
        <div className="empty">A carregar…</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Par</th>
              <th>Taxa</th>
              <th>Fonte</th>
            </tr>
          </thead>
          <tbody>
            {(rates ?? []).map((r) => (
              <tr key={r.id}>
                <td>{r.referenceDate}</td>
                <td>
                  {r.fromCurrency} → {r.toCurrency}
                </td>
                <td>{r.rate}</td>
                <td>{r.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
