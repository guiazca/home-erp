import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { type ProviderFull } from '../../../lib/contracts';
import { formatDate, civilDateOf } from '../../../lib/format';
import { Button, ErrorAlert, UnsavedChangesGuard, useIsDirty } from '../../../ui';
import { useContractRefresh } from './contract-refresh';
import { usePagedHistory } from './use-paged-history';
import { queryKeys } from '../../../lib/query-keys';

export function Providers({
  providers,
  locale,
  writable,
  onSaved,
}: {
  providers: ProviderFull[];
  locale: string;
  writable: boolean;
  onSaved: () => void;
}) {
  const { t } = useTranslation('contracts');
  const refresh = useContractRefresh();
  const [editing, setEditing] = useState<ProviderFull | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [serviceType, setServiceType] = useState('');
  const [country, setCountry] = useState('');
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const reset = () => {
    setEditing(null);
    setName('');
    setNotes('');
    setServiceType('');
    setCountry('');
    // The cancel button leaves the page with the focus: the name field is where the next step is.
    nameField.current?.focus();
  };
  const save = useMutation({
    mutationFn: () =>
      editing
        ? api.patch(`/finance/providers/${editing.id}`, {
            name,
            notes: notes || null,
            serviceType: serviceType || null,
            country: country ? country.toUpperCase() : null,
          })
        : api.post('/finance/providers', {
            name,
            notes: notes || undefined,
            serviceType: serviceType || undefined,
            // Same normalisation as the edit (WEB-05-08): upper case, so a code never depends on the path.
            country: country ? country.toUpperCase() : undefined,
          }),
    onSuccess: () => {
      onSaved();
      reset();
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (p: ProviderFull) => api.patch(`/finance/providers/${p.id}`, { isActive: !p.isActive }),
    onSuccess: refresh,
  });

  const dirty = useIsDirty([name, notes, serviceType, country]);
  return (
    <section className="card" style={{ marginBottom: 'var(--space-4)' }}>
      <h2>{t('providers.title')}</h2>
      <ErrorAlert error={save.error ?? toggle.error} />
      {writable && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="field">
              <label htmlFor="sup-name">{editing ? t('providers.nameEdit') : t('providers.nameNew')}</label>
              <input id="sup-name" ref={nameField} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="sup-notes">{t('providers.notes')}</label>
              <input id="sup-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </div>
            <div className="field">
              <label htmlFor="sup-service">{t('providers.serviceType')}</label>
              <input id="sup-service" value={serviceType} onChange={(e) => setServiceType(e.target.value)} maxLength={40} />
            </div>
            <div className="field">
              <label htmlFor="sup-country">{t('providers.country')}</label>
              <input
                id="sup-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                maxLength={2}
                pattern="[A-Za-z]{2}"
                title={t('providers.countryHint')}
              />
            </div>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <div className="row">
                <Button type="submit" busy={save.isPending} busyLabel={t('saving')}>
                  {editing ? t('save') : t('providers.create')}
                </Button>
                {editing && (
                  <Button type="button" variant="secondary" onClick={reset}>
                    {t('cancel')}
                  </Button>
                )}
              </div>
            </div>
          </form>
        </>
      )}
      {providers.length > 0 && (
        <div className="table-wrap">
          <table>
            <tbody>
              {providers.map((p) => (
                <tr key={p.id} className={p.isActive ? undefined : 'row--archived'}>
                  <td>
                    {p.name} {!p.isActive && <span className="badge badge--warning">{t('providers.archived')}</span>}
                    <div className="small muted">
                      {t('providers.counts', { contracts: p.contractCount, bills: p.billCount })}
                      {p.notes ? ` · ${p.notes}` : ''}
                    </div>
                    {writable && (
                      <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setEditing(p);
                            setName(p.name);
                            setNotes(p.notes ?? '');
                            setServiceType(p.serviceType ?? '');
                            setCountry(p.country ?? '');
                            nameField.current?.focus();
                          }}
                        >
                          {t('row.edit')}
                        </Button>
                        <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(p)}>
                          {p.isActive ? t('providers.archive') : t('providers.reactivate')}
                        </Button>
                      </div>
                    )}
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      <Button
                        variant="secondary"
                        aria-expanded={historyOf === p.id}
                        onClick={() => setHistoryOf(historyOf === p.id ? null : p.id)}
                      >
                        {t('providers.history.open')}
                      </Button>
                    </div>
                    {historyOf === p.id && <ProviderHistory providerId={p.id} locale={locale} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Audit actions of a supplier, with their label key. Any other action is said in words (WEB-05-10). */
const PROVIDER_ACTION_KEYS: Record<string, string> = {
  'provider.created': 'created',
  'provider.updated': 'updated',
  'provider.archived': 'archived',
  'provider.reactivated': 'reactivated',
};
const PROVIDER_FIELDS = new Set(['name', 'serviceType', 'country', 'notes', 'isActive']);

interface ProviderHistoryEvent {
  action: string;
  occurredAt: string;
  changedFields: string[];
}

/** Audit trail of one supplier, page by page (DE-12). Shows the names of the changed fields, never their values. */
function ProviderHistory({ providerId, locale }: { providerId: string; locale: string }) {
  const { t } = useTranslation('contracts');
  const history = usePagedHistory<ProviderHistoryEvent>(
    queryKeys.providerHistory.ofProvider(providerId),
    `/finance/providers/${providerId}/history`,
  );
  const events = history.data?.pages.flatMap((p) => p.items) ?? [];
  if (history.isLoading) return <div className="small muted">{t('loading')}</div>;
  if (history.isError) return <ErrorAlert error={history.error} />;
  if (events.length === 0) return <div className="small muted">{t('providers.history.empty')}</div>;
  return (
    <div style={{ marginTop: 'var(--space-2)' }}>
      <ul className="small muted">
        {events.map((e, i) => (
          // The list only grows at the end, so the position is a stable key.
          <li key={i}>
            {/* WEB-05-12: the civil day of the household, not the UTC day of the instant. */}
            {formatDate(civilDateOf(e.occurredAt), locale)} —{' '}
            {PROVIDER_ACTION_KEYS[e.action]
              ? t(`providers.history.actions.${PROVIDER_ACTION_KEYS[e.action]}`)
              : t('providers.history.actions.other')}
            {e.changedFields.length > 0 && (
              <>
                {' '}
                (
                {e.changedFields
                  .filter((f) => PROVIDER_FIELDS.has(f))
                  .map((f) => t(`providers.history.fields.${f}`))
                  .join(', ')}
                )
              </>
            )}
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <Button variant="secondary" className="small" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          {t('history.more')}
        </Button>
      )}
      <ErrorAlert error={history.error} />
    </div>
  );
}
