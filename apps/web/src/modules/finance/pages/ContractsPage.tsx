import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import { FREQUENCY_LABELS, endsWithin, type ContractItem, type ProviderFull, isWebLink } from '../../../lib/contracts';
import { formatDate, formatMoney, todayIso } from '../../../lib/format';
import { Button, ErrorAlert } from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { Providers } from './ContractProviders';
import { ContractForm } from './ContractForm';
import { Checks } from './ContractChecks';
import { queryKeys } from '../../../lib/query-keys';

/** Days ahead at which a promotion's end is flagged in the list (WEB-05-17: named, not a bare number). */
const CONTRACT_ENDING_WARNING_DAYS = 60;

/**
 * Contratos e fornecedores, com a conferência contrato × fatura × banco.
 * A comparação e as explicações vêm da API; este ecrã só as mostra.
 */

export function ContractsPage({ me }: { me: Me }) {
  const { t } = useTranslation('contracts');
  const locale = me.household.locale;
  const writable = canWrite(me);
  const [editing, setEditing] = useState<ContractItem | 'new' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showProviders, setShowProviders] = useState(false);
  const contracts = useQuery<ContractItem[]>({
    queryKey: queryKeys.contracts.all,
    queryFn: () => api.get<ContractItem[]>('/finance/contracts'),
  });
  const providers = useQuery<ProviderFull[]>({
    queryKey: queryKeys.providers.all,
    queryFn: () => api.get<ProviderFull[]>('/finance/providers'),
  });

  if (contracts.isLoading || providers.isLoading) return <div className="empty">{t('loading')}</div>;
  if (contracts.isError || providers.isError) return <ErrorAlert error={contracts.error ?? providers.error} />;

  const list = contracts.data ?? [];
  const suppliers = providers.data ?? [];
  const selected = list.find((c) => c.id === selectedId) ?? null;
  const today = todayIso();

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        <div className="row">
          <Button variant="secondary" aria-expanded={showProviders} onClick={() => setShowProviders(!showProviders)}>
            {t('providersButton')}
          </Button>
          {writable && (
            <Button disabled={!suppliers.some((p) => p.isActive)} onClick={() => setEditing(editing === 'new' ? null : 'new')}>
              {t('newContract')}
            </Button>
          )}
        </div>
      </div>

      {/* Depois de criar o primeiro fornecedor o painel continua aberto. */}
      {(showProviders || (writable && suppliers.length === 0)) && (
        <Providers providers={suppliers} locale={locale} writable={writable} onSaved={() => setShowProviders(true)} />
      )}
      {editing && writable && (
        <ContractForm
          key={editing === 'new' ? 'new' : editing.id}
          me={me}
          contract={editing === 'new' ? null : editing}
          providers={suppliers}
          onDone={() => setEditing(null)}
        />
      )}

      {list.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{suppliers.length === 0 ? t('empty.noProvider') : t('empty.hint')}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('columns.contract')}</th>
                <th className="num">{t('columns.expectedToday')}</th>
                <th>{t('columns.frequency')}</th>
                <th>{t('columns.term')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={c.isActive ? undefined : 'row--archived'}>
                  <td>
                    <strong>{c.name}</strong> {!c.isActive && <span className="badge badge--warning">{t('row.terminated')}</span>}
                    <div className="small muted">
                      {c.provider.name}
                      {c.category ? ` · ${c.category.name}` : ''}
                    </div>
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      <Button
                        variant="secondary"
                        aria-pressed={c.id === selectedId}
                        onClick={() => setSelectedId(c.id === selectedId ? null : c.id)}
                      >
                        {t('row.checkBills')}
                      </Button>
                      {writable && (
                        <Button variant="secondary" onClick={() => setEditing(c)}>
                          {t('row.edit')}
                        </Button>
                      )}
                      {isWebLink(c.documentUrl) && (
                        <a className="button secondary" href={c.documentUrl} target="_blank" rel="noopener noreferrer">
                          {t('row.openContract')}
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="num">
                    {c.priceType === 'VARIABLE'
                      ? t('row.variable')
                      : c.expectedToday
                        ? formatMoney(c.expectedToday, c.currency, locale)
                        : '—'}
                    {c.discountAmount && (
                      <div className="small muted">
                        {t('row.discount', { amount: formatMoney(c.discountAmount, c.currency, locale) })}
                        {c.promoEndsOn ? t('row.discountUntil', { date: formatDate(c.promoEndsOn, locale) }) : ''}
                      </div>
                    )}
                    {c.isActive && c.discountAmount && c.promoEndsOn && endsWithin(c.promoEndsOn, today, CONTRACT_ENDING_WARNING_DAYS) && (
                      <span className="badge badge--warning">{t('row.discountEnding')}</span>
                    )}
                  </td>
                  <td className="muted">{FREQUENCY_LABELS[c.frequency] ?? c.frequency}</td>
                  <td className="muted">
                    {formatDate(c.startDate, locale)} → {c.endDate ? formatDate(c.endDate, locale) : t('columns.noEnd')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && <Checks key={selected.id} me={me} contract={selected} />}
    </>
  );
}
