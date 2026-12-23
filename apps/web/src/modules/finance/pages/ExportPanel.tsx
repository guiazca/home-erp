import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { todayIso } from '../../../lib/format';

/**
 * Exportação CSV. O servidor decide o conteúdo (sempre só deste household) e
 * respeita a pesquisa e o tipo escolhidos acima. «Simples»: uma linha por
 * transação. «Contabilística»: uma linha por lançamento (cada transação aparece
 * em conta e categoria). Cada linha traz a sua moeda; nada é somado entre moedas.
 */
export function ExportPanel({ search, kind }: { search: string; kind: string }) {
  const { t } = useTranslation('report');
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
      <h2 style={{ margin: 0 }}>{t('exportPanel.title')}</h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="x-from">{t('exportPanel.from')}</label>
          <input id="x-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="x-to">{t('exportPanel.to')}</label>
          <input id="x-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="x-mode">{t('exportPanel.format')}</label>
          <select id="x-mode" value={mode} onChange={(e) => setMode(e.target.value as 'simple' | 'ledger')}>
            <option value="simple">{t('exportPanel.simple')}</option>
            <option value="ledger">{t('exportPanel.ledger')}</option>
          </select>
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {search || kind ? t('exportPanel.respectsFilters') : ''}
        {t('exportPanel.currency')}
        {mode === 'simple' ? t('exportPanel.transfersSimple') : t('exportPanel.ledgerHint')}
      </p>
      <div className="row">
        {invalid ? (
          <button disabled>{t('exportPanel.download')}</button>
        ) : (
          <a className="button" href={`/api/v1/finance/reports/export/transactions?${params.toString()}`} download>
            {t('exportPanel.download')}
          </a>
        )}
      </div>
    </div>
  );
}
