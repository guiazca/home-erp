import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me, type Provider } from '../../../lib/api';
import { Button, QueryState } from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { SERVICE_TYPE_KEYS } from './service-types';
import { ProviderForm } from './UtilityProviderForm';
import { ProviderPanel } from './UtilityProviderPanel';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Contas de serviços: fornecedores, faturas com consumo, histórico e
 * comparação entre períodos. A decomposição da variação (consumo vs. preço vs.
 * impostos) é calculada pela API; aqui só se mostra o resultado.
 */
export function UtilitiesPage({ me }: { me: Me }) {
  const { t } = useTranslation('utilities');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [providerId, setProviderId] = useState('');
  const [showProvider, setShowProvider] = useState(false);

  const providerList = useQuery<Provider[]>({
    queryKey: queryKeys.providers.all,
    queryFn: () => api.get<Provider[]>('/finance/providers'),
  });
  const providers = providerList.data;

  useEffect(() => {
    if (!providerId && providers && providers.length > 0) setProviderId(providers[0]!.id);
  }, [providers, providerId]);

  const list = providers;
  if (!list) return <QueryState query={providerList}>{() => null}</QueryState>;
  const current = list.find((p) => p.id === providerId) ?? null;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {canWrite(me) && (
          <Button variant={showProvider ? 'secondary' : 'primary'} onClick={() => setShowProvider(!showProvider)}>
            {showProvider ? t('cancel') : t('newProvider')}
          </Button>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('intro')}
      </p>

      {canWrite(me) && showProvider && (
        <ProviderForm
          defaultCountry={me.preferences?.country ?? ''}
          onDone={(id) => {
            setShowProvider(false);
            setProviderId(id);
            void queryClient.invalidateQueries({ queryKey: queryKeys.providers.all });
          }}
        />
      )}

      {list.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{t('empty.hint')}</p>
        </div>
      ) : (
        <>
          <div className="card row" style={{ marginBottom: 'var(--space-4)' }}>
            <label htmlFor="provider" className="small">
              {t('provider.label')}
            </label>
            <select id="provider" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {t('provider.option', { name: p.name, service: serviceLabel(p.serviceType, t) })}
                </option>
              ))}
            </select>
          </div>
          {current && <ProviderPanel key={current.id} provider={current} me={me} locale={locale} />}
        </>
      )}
    </>
  );
}

/** Rótulo do tipo de serviço; um tipo desconhecido mostra-se como veio da API. */
function serviceLabel(type: string | null, t: (key: string) => string): string {
  if (!type) return '—';
  const key = type.toLowerCase();
  return (SERVICE_TYPE_KEYS as readonly string[]).includes(key) ? t(`serviceTypes.${key}`) : type;
}
