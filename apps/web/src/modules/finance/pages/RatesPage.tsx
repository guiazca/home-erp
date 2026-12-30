import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import i18next from '../../../i18n';
import { api, type Me, type ReportingRate } from '../../../lib/api';
import { formatDate, formatDecimal, formatRate, todayIso } from '../../../lib/format';
import { readDecimal, type DecimalReading } from '../../../lib/amount';
import { Button, DateField, ErrorAlert, Loading, EmptyState, TextField, UnsavedChangesGuard, useSavedBaseline } from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { queryKeys } from '../../../lib/query-keys';

/** The API keeps a rate with up to 12 decimal places (rate-policy and the controller). */
const RATE_RULE = { maxDecimals: 12 };

/**
 * A rate as the API takes it. A comma marks the decimals, as in the rest of the app, and
 * then dots only group thousands («1.234,5»). Without a comma the dot is the decimal point,
 * as it has always been («0.165», «1.165» is 1.165): reading it as thousands would
 * silently change the rate.
 */
export function readRate(text: string): DecimalReading {
  const trimmed = text.trim();
  if (trimmed.includes(',')) {
    const reading = readDecimal(trimmed, RATE_RULE);
    return reading.ok ? reading : { ok: false, error: reading.error };
  }
  if (/^\d+(\.\d+)?$/.test(trimmed)) return { ok: true, value: trimmed, grouped: false };
  return { ok: false, error: i18next.t('reading.invalid', { ns: 'rates' }) };
}

/**
 * Taxas de câmbio manuais, usadas SÓ para converter valores nos relatórios.
 * Não são a taxa efetiva de uma transferência Brasil–Portugal. Os registos
 * não se editam: uma correção é uma nova taxa para a mesma data.
 */
export function RatesPage({ me }: { me: Me }) {
  const { t } = useTranslation('rates');
  const queryClient = useQueryClient();
  const writable = canWrite(me);
  // Por páginas: "Carregar mais" pede a seguinte, nunca corta a lista em silêncio.
  const ratesQuery = useInfiniteQuery({
    queryKey: queryKeys.exchangeRates.all,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.get<{ items: ReportingRate[]; nextCursor: string | null }>(
        pageParam ? `/finance/exchange-rates?cursor=${encodeURIComponent(pageParam)}` : '/finance/exchange-rates',
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const isLoading = ratesQuery.isLoading;
  const rates = ratesQuery.data?.pages.flatMap((p) => p.items);

  // The other currency of the person, when there is one; otherwise it is left to be written.
  const preferred = me.preferences?.currency;
  const [fromCurrency, setFrom] = useState(preferred && preferred !== me.household.baseCurrency ? preferred : '');
  const [toCurrency, setTo] = useState(me.household.baseCurrency);
  const [rate, setRate] = useState('');
  const [referenceDate, setDate] = useState(todayIso());
  const [source, setSource] = useState('');

  const rateReading = rate.trim() === '' ? null : readRate(rate);
  const { dirty, markSaved } = useSavedBaseline([fromCurrency, toCurrency, rate, referenceDate, source]);
  const create = useMutation({
    // What was sent comes back in onSuccess: it is what is saved, whatever was typed meanwhile.
    mutationFn: (_sent: { fromCurrency: string; toCurrency: string; referenceDate: string }) =>
      api.post('/finance/exchange-rates', {
        fromCurrency,
        toCurrency,
        rate: rateReading?.ok ? rateReading.value : rate,
        referenceDate,
        source,
      }),
    onSuccess: (_created, sent) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.exchangeRates.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.reportMonthly.all });
      setRate('');
      setSource('');
      // The pair and the date stay for the next rate: saved, not pending (#619).
      markSaved([sent.fromCurrency, sent.toCurrency, '', sent.referenceDate, '']);
    },
  });

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>
      <ErrorAlert error={create.error} />
      {writable && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
          <form
            className="card"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate({ fromCurrency, toCurrency, referenceDate });
            }}
          >
            <div className="form-row">
              <TextField label={t('form.from')} value={fromCurrency} maxLength={3} onChange={(v) => setFrom(v.toUpperCase())} required />
              <TextField label={t('form.to')} value={toCurrency} maxLength={3} onChange={(v) => setTo(v.toUpperCase())} required />
              <TextField
                label={t('form.rate', { from: fromCurrency || '…', to: toCurrency })}
                value={rate}
                inputMode="decimal"
                placeholder={t('form.ratePlaceholder')}
                onChange={setRate}
                required
                invalid={rateReading !== null && !rateReading.ok}
                // The number understood is shown when separators were read, so «1.165» is not taken for a thousand silently.
                hint={
                  rateReading?.ok && /[.,]/.test(rate)
                    ? i18next.t('readAs', { ns: 'common', value: formatDecimal(rateReading.value) })
                    : undefined
                }
                error={rateReading && !rateReading.ok ? rateReading.error : undefined}
              />
              <DateField label={t('form.date')} value={referenceDate} onChange={setDate} required />
              <TextField
                label={t('form.source')}
                value={source}
                placeholder={t('form.sourcePlaceholder')}
                onChange={setSource}
                required
                minLength={3}
              />
            </div>
            <Button
              type="submit"
              busy={create.isPending}
              busyLabel={t('form.submitting')}
              disabled={rateReading !== null && !rateReading.ok}
            >
              {t('form.submit')}
            </Button>
          </form>
        </>
      )}

      {ratesQuery.isError && (rates ?? []).length > 0 && (
        <div className="section-gap-sm">
          <ErrorAlert error={ratesQuery.error} />
        </div>
      )}
      {isLoading ? (
        <Loading label={t('loading')} />
      ) : (rates ?? []).length === 0 ? (
        ratesQuery.isError ? (
          <div className="card section-gap-sm">
            <ErrorAlert error={ratesQuery.error} />
          </div>
        ) : (
          <EmptyState title={t('empty.title')}>{t('empty.hint')}</EmptyState>
        )
      ) : (
        <div className="card table-wrap section-gap-sm">
          <table>
            <thead>
              <tr>
                <th>{t('table.date')}</th>
                <th>{t('table.pair')}</th>
                <th className="num">{t('table.rate')}</th>
                <th>{t('table.source')}</th>
              </tr>
            </thead>
            <tbody>
              {(rates ?? []).map((r) => (
                <tr key={r.id}>
                  <td>{formatDate(r.referenceDate, me.household.locale)}</td>
                  <td>
                    {r.fromCurrency} → {r.toCurrency}
                  </td>
                  <td className="num">{formatRate(r.rate)}</td>
                  <td>{r.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ratesQuery.hasNextPage && (
            <div className="row" style={{ justifyContent: 'center', padding: 'var(--space-3)' }}>
              <Button variant="secondary" disabled={ratesQuery.isFetchingNextPage} onClick={() => void ratesQuery.fetchNextPage()}>
                {t('loadMore')}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
