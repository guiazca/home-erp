import { useState } from 'react';
import { todayIso } from '../lib/format';

/**
 * Exportação CSV. O servidor decide o conteúdo (sempre só deste household) e
 * respeita a pesquisa e o tipo escolhidos acima. «Simples»: uma linha por
 * transação. «Contabilística»: uma linha por lançamento (cada transação aparece
 * em conta e categoria). Cada linha traz a sua moeda; nada é somado entre moedas.
 */
export function ExportPanel({ search, kind }: { search: string; kind: string }) {
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [mode, setMode] = useState<'simple' | 'ledger'>('simple');

  const params = new URLSearchParams({ from, to, mode });
  if (search) params.set('search', search);
  if (kind) params.set('kind', kind);
  const invalid = !from || !to || from > to;

  return (
    <div className="card stack" style={{ marginBottom: 'var(--space-4)' }}>
      <h2 style={{ margin: 0 }}>Exportar CSV</h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="x-from">De</label>
          <input id="x-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="x-to">Até</label>
          <input id="x-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="x-mode">Formato</label>
          <select id="x-mode" value={mode} onChange={(e) => setMode(e.target.value as 'simple' | 'ledger')}>
            <option value="simple">Simples — uma linha por transação</option>
            <option value="ledger">Contabilística — uma linha por lançamento</option>
          </select>
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {search || kind ? 'Respeita a pesquisa e o tipo escolhidos abaixo. ' : ''}Os valores mantêm a moeda de cada movimento.
        {mode === 'simple'
          ? ' Transferências aparecem numa só linha, com a conta e o valor de destino em colunas próprias.'
          : ' Cada transação aparece duas vezes (conta e categoria), como num razão.'}
      </p>
      <div className="row">
        {invalid ? (
          <button disabled>Descarregar CSV</button>
        ) : (
          <a className="button" href={`/api/v1/reports/export/transactions?${params.toString()}`} download>
            Descarregar CSV
          </a>
        )}
      </div>
    </div>
  );
}
