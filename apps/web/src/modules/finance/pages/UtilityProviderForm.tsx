import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Provider } from '../../../lib/api';
import { Button, ErrorAlert, UnsavedChangesGuard, useFocusOnOpen, useIsDirty } from '../../../ui';
import { SERVICE_TYPE_KEYS } from './service-types';

export function ProviderForm({ defaultCountry, onDone }: { defaultCountry: string; onDone: (id: string) => void }) {
  const { t } = useTranslation('utilities');
  const [name, setName] = useState('');
  const [serviceType, setServiceType] = useState('electricity');
  const [country, setCountry] = useState(defaultCountry);
  const create = useMutation({
    mutationFn: () => api.post<Provider>('/finance/providers', { name, serviceType, country: country || undefined }),
    onSuccess: (p) => onDone(p.id),
  });
  const dirty = useIsDirty([name, serviceType, country]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card stack"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!create.isPending) create.mutate();
        }}
      >
        <h2 ref={heading} tabIndex={-1} style={{ margin: 0 }}>
          {t('providerForm.title')}
        </h2>
        <ErrorAlert error={create.error} />
        <div className="form-row">
          <div className="field">
            <label htmlFor="pv-name">{t('providerForm.name')}</label>
            <input id="pv-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="pv-type">{t('providerForm.serviceType')}</label>
            <select id="pv-type" value={serviceType} onChange={(e) => setServiceType(e.target.value)}>
              {SERVICE_TYPE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {t(`serviceTypes.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pv-country">{t('providerForm.country')}</label>
            <input id="pv-country" value={country} maxLength={2} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
          </div>
        </div>
        <div className="row">
          <Button type="submit" busy={create.isPending} busyLabel={t('providerForm.creating')}>
            {t('providerForm.create')}
          </Button>
        </div>
      </form>
    </>
  );
}
