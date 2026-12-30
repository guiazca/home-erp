import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import { newIdempotencyKey } from '../../../lib/benefits';
import { amountFieldText, amountRule, readField, toApiDecimal } from '../../../lib/amount';
import { PersonSelect } from '../../../lib/people';
import { ConfirmDialog, Button, ErrorAlert, FormCard, Loading, MoneyField, SelectField, TextField, useIsDirty } from '../../../ui';
import { useCalendarRefresh } from './calendar-refresh';
import { queryKeys } from '../../../lib/query-keys';

interface ManualEvent {
  title: string;
  kind: string;
  description: string | null;
  startDate: string;
  frequency: string | null;
  endDate: string | null;
  amount: string | null;
  currency: string | null;
  amountIsEstimate: boolean;
  personId: string | null;
  isCancelled: boolean;
}

export function EventForm({ me, eventId, onDone }: { me: Me; eventId: string | null; onDone: () => void }) {
  const existing = useQuery<ManualEvent>({
    queryKey: queryKeys.calendarEvent.one(eventId),
    queryFn: () => api.get<ManualEvent>(`/finance/calendar/events/${eventId}`),
    enabled: eventId !== null,
    staleTime: 0,
  });
  if (eventId && !existing.data) return existing.isError ? <ErrorAlert error={existing.error} /> : <Loading />;
  return <EventFields me={me} eventId={eventId} event={existing.data ?? null} onDone={onDone} />;
}

function EventFields({ me, eventId, event, onDone }: { me: Me; eventId: string | null; event: ManualEvent | null; onDone: () => void }) {
  const { t } = useTranslation('calendar');
  const refresh = useCalendarRefresh();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [storedAmount] = useState(() => (event ? amountFieldText(event.amount, event.currency ?? me.household.baseCurrency) : ''));
  const [f, setF] = useState({
    title: event?.title ?? '',
    kind: event?.kind ?? 'OTHER',
    description: event?.description ?? '',
    startDate: event?.startDate ?? '',
    frequency: event?.frequency ?? '',
    endDate: event?.endDate ?? '',
    amount: storedAmount,
    currency: event?.currency ?? me.preferences?.currency ?? me.household.baseCurrency,
    amountIsEstimate: event?.amountIsEstimate ?? true,
    personId: event?.personId ?? '',
  });
  const set = (key: keyof typeof f) => (value: string) => setF({ ...f, [key]: value });
  const amountReadable = !f.amount || readField(f.amount, amountRule(f.currency), storedAmount).ok;

  const save = useMutation({
    mutationFn: (cancelSeries: boolean) => {
      const empty = eventId ? null : undefined;
      const body = {
        title: f.title,
        kind: f.kind,
        description: f.description || empty,
        startDate: f.startDate,
        frequency: f.frequency || empty,
        endDate: f.endDate || empty,
        amount: f.amount ? toApiDecimal(f.amount, amountRule(f.currency), storedAmount) : empty,
        currency: f.amount ? f.currency.toUpperCase() : empty,
        amountIsEstimate: f.amountIsEstimate,
        personId: f.personId || empty,
      };
      return eventId
        ? api.patch(`/finance/calendar/events/${eventId}`, { ...body, ...(cancelSeries ? { isCancelled: true } : {}) })
        : api.post('/finance/calendar/events', { ...body, idempotencyKey });
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const [endingSeries, setEndingSeries] = useState(false);
  const dirty = useIsDirty([JSON.stringify(f)]);
  return (
    <>
      <FormCard
        dirty={dirty}
        title={eventId ? t('form.editTitle') : t('form.newTitle')}
        hint={t('form.hint')}
        pending={save.isPending}
        error={save.error}
        focusOnMount
        onSubmit={() => save.mutate(false)}
        onCancel={onDone}
      >
        <div className="form-row">
          <TextField label={t('form.title')} value={f.title} onChange={set('title')} required maxLength={140} />
          <SelectField label={t('form.category')} value={f.kind} onChange={set('kind')}>
            <option value="TAX">{t('form.kindTax')}</option>
            <option value="INSURANCE">{t('form.kindInsurance')}</option>
            <option value="OTHER">{t('form.kindOther')}</option>
          </SelectField>
          <TextField label={t('form.startDate')} type="date" value={f.startDate} onChange={set('startDate')} required />
          <SelectField label={t('form.repeat')} value={f.frequency} onChange={set('frequency')}>
            <option value="">{t('form.onceOnly')}</option>
            <option value="WEEKLY">{t('form.weekly')}</option>
            <option value="BIWEEKLY">{t('form.biweekly')}</option>
            <option value="MONTHLY">{t('form.monthly')}</option>
            <option value="BIMONTHLY">{t('form.bimonthly')}</option>
            <option value="QUARTERLY">{t('form.quarterly')}</option>
            <option value="SEMIANNUAL">{t('form.semiannual')}</option>
            <option value="ANNUAL">{t('form.annual')}</option>
          </SelectField>
          {f.frequency && <TextField label={t('form.until')} type="date" value={f.endDate} onChange={set('endDate')} />}
        </div>
        <div className="form-row">
          <MoneyField
            label={t('form.amount')}
            currency={f.currency}
            prefilled={storedAmount}
            value={f.amount}
            onChange={set('amount')}
            placeholder={t('form.unknownAmount')}
          />
          <TextField label={t('form.currency')} value={f.currency} onChange={set('currency')} maxLength={3} pattern="[A-Za-z]{3}" />
          <SelectField
            label={t('form.amountIs')}
            value={f.amountIsEstimate ? '1' : '0'}
            onChange={(v) => setF({ ...f, amountIsEstimate: v === '1' })}
          >
            <option value="1">{t('form.estimate')}</option>
            <option value="0">{t('form.confirmed')}</option>
          </SelectField>
          <PersonSelect label={t('form.who')} value={f.personId} onChange={set('personId')} emptyLabel={t('form.householdShared')} />
        </div>
        <TextField label={t('form.notes')} value={f.description} onChange={set('description')} maxLength={1000} />
        {eventId && (
          <p>
            {/* Not a form submit: the amount has to be checked here too. */}
            <Button variant="secondary" disabled={!amountReadable || save.isPending} onClick={() => setEndingSeries(true)}>
              {t('form.endSeries')}
            </Button>{' '}
            <span className="small muted">{t('form.endSeriesNote')}</span>
          </p>
        )}
      </FormCard>
      {/* Outside the form: a dialog's own <form> must not be nested in it. */}
      {endingSeries && (
        <ConfirmDialog
          title={t('confirmEndSeries.title')}
          confirmLabel={t('confirmEndSeries.confirm')}
          onCancel={() => setEndingSeries(false)}
          onConfirm={() => {
            setEndingSeries(false);
            save.mutate(true);
          }}
        >
          <p>{t('form.endSeriesNote')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
