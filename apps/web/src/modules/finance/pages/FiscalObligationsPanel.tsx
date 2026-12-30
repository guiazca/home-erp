import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import { Button, ErrorAlert, SelectField, TextField } from '../../../ui';
import { formatDate } from '../../../lib/format';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Structural reference from GET /finance/calendar/fiscal-catalogue. The server owns the ids and
 * months; the names, notes and official links are texts in the catalogue (ADR-0036).
 */
interface Obligation {
  id: string;
  country: 'BR' | 'PT';
  scope: 'NATIONAL' | 'STATE' | 'MUNICIPAL';
  approxMonth: number | null;
  checkedOn: string;
}

const outcomeKey = (o: Obligation, startDate: string) => `${o.id}-${startDate}`;

/**
 * Activates annual tax reminders on the calendar (issue #533). Each activation is an
 * ordinary manual event the user can edit, so the proposed date is only a starting point.
 */
export function FiscalObligationsPanel() {
  const { t, i18n } = useTranslation('calendar');
  const queryClient = useQueryClient();
  const texts = (o: Obligation) => {
    const sourceKey = `fiscal.obligations.${o.id}.sourceUrl`;
    return {
      name: t(`fiscal.obligations.${o.id}.name`),
      note: t(`fiscal.obligations.${o.id}.note`),
      sourceUrl: i18n.exists(`fiscal.obligations.${o.id}.sourceUrl`, { ns: 'calendar' }) ? t(sourceKey) : null,
    };
  };
  const nextYear = new Date(`${todayIso()}T00:00:00Z`).getUTCFullYear() + 1;
  const [country, setCountry] = useState<Obligation['country']>('PT');
  const [year, setYear] = useState(String(nextYear));
  const [dates, setDates] = useState<Record<string, string>>({});
  // By obligation and date: what was added for one year says nothing about another.
  const [outcome, setOutcome] = useState<Record<string, 'added' | 'existing'>>({});

  const catalogue = useQuery({
    queryKey: queryKeys.calendar.fiscalCatalogue(),
    queryFn: () => api.get<Obligation[]>('/finance/calendar/fiscal-catalogue'),
    staleTime: Infinity,
  });

  const add = useMutation({
    mutationFn: ({ o, startDate }: { o: Obligation; startDate: string }) =>
      api.post<{ id: string; replayed: boolean }>('/finance/calendar/events', {
        title: texts(o).name,
        startDate,
        kind: 'TAX',
        description: `${texts(o).note} ${t('fiscal.approxNote')}`,
        idempotencyKey: `fiscal-${o.id}-${startDate}`,
      }),
    onSuccess: (res, { o, startDate }) => {
      setOutcome((prev) => ({ ...prev, [outcomeKey(o, startDate)]: res.replayed ? 'existing' : 'added' }));
      void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all });
    },
  });

  const proposedDate = (o: Obligation) => (o.approxMonth === null ? '' : `${year}-${String(o.approxMonth).padStart(2, '0')}-01`);

  const rows = (Array.isArray(catalogue.data) ? catalogue.data : []).filter((o) => o.country === country);

  return (
    <section className="card" aria-label={t('fiscal.title')}>
      <h2 style={{ marginTop: 0 }}>{t('fiscal.title')}</h2>
      <p className="small muted">{t('fiscal.hint')}</p>
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'end' }}>
        <SelectField label={t('fiscal.country')} value={country} onChange={(v) => setCountry(v as Obligation['country'])}>
          <option value="PT">{t('fiscal.countries.PT')}</option>
          <option value="BR">{t('fiscal.countries.BR')}</option>
        </SelectField>
        <SelectField
          label={t('fiscal.year')}
          value={year}
          onChange={(v) => {
            setYear(v);
            setDates({});
          }}
        >
          <option value={String(nextYear)}>{nextYear}</option>
          <option value={String(nextYear + 1)}>{nextYear + 1}</option>
        </SelectField>
      </div>
      {catalogue.isLoading && <p className="empty small">{t('fiscal.loading')}</p>}
      {catalogue.isError && <ErrorAlert error={catalogue.error} />}
      {add.isError && <ErrorAlert error={add.error} />}
      <ul style={{ listStyle: 'none', padding: 0, margin: '1rem 0 0' }}>
        {rows.map((o) => {
          const date = dates[o.id] ?? proposedDate(o);
          const state = outcome[outcomeKey(o, date)];
          const txt = texts(o);
          return (
            <li key={o.id} style={{ borderTop: '1px solid var(--border, #ddd)', padding: '0.75rem 0' }}>
              <strong>{txt.name}</strong> <span className="small muted">· {t(`fiscal.scope.${o.scope}`)}</span>
              <p className="small" style={{ margin: '0.25rem 0' }}>
                {txt.note}{' '}
                {txt.sourceUrl && (
                  <a href={txt.sourceUrl} target="_blank" rel="noreferrer">
                    {t('fiscal.source')}
                  </a>
                )}
                <span className="small muted"> · {t('fiscal.checkedOn', { date: formatDate(o.checkedOn) })}</span>
              </p>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'end' }}>
                <TextField
                  label={t('fiscal.date')}
                  type="date"
                  value={date}
                  hint={o.approxMonth === null ? t('fiscal.noMonth') : t('fiscal.approxNote')}
                  onChange={(v) => setDates((prev) => ({ ...prev, [o.id]: v }))}
                />
                <Button type="button" disabled={!date || add.isPending} onClick={() => add.mutate({ o, startDate: date })}>
                  {t('fiscal.add')}
                </Button>
                {state && <span className="small">{t(state === 'added' ? 'fiscal.added' : 'fiscal.existing')}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
