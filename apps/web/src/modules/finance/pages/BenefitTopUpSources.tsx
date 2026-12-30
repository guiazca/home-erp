import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { type BenefitCard, type TopUpMatchesData, type TopUpSuggestion } from '../../../lib/benefits';
import { formatDate, formatMoney } from '../../../lib/format';
import { Button, ErrorAlert } from '../../../ui';
import { useBenefitRefresh } from './benefit-refresh';
import { queryKeys } from '../../../lib/query-keys';

const KIND_HINT: Record<TopUpSuggestion['kind'], string> = {
  SAME_LOAD_AS_TRANSFER: 'topUpSources.sameLoad',
  POSSIBLE_BANK_SOURCE: 'topUpSources.possibleSource',
};

/**
 * Bank movements that may have funded a top-up, with the person's decision (issue #288).
 * Confirming or rejecting records a choice only: balances and transactions do not change.
 */
export function TopUpSources({ card, locale, writable }: { card: BenefitCard; locale: string; writable: boolean }) {
  const { t } = useTranslation('benefits');
  const refresh = useBenefitRefresh();
  const matches = useQuery<TopUpMatchesData>({
    queryKey: queryKeys.benefitTopUpMatches.ofCard(card.id),
    queryFn: () => api.get<TopUpMatchesData>(`/finance/benefit-cards/${card.id}/top-up-matches`),
  });
  const decide = useMutation({
    mutationFn: (v: { topUpId: string; bankTransactionId: string; decision: 'CONFIRMED' | 'REJECTED' }) =>
      api.post(`/finance/benefit-cards/${card.id}/top-up-links`, v),
    onSuccess: refresh,
  });

  if (matches.isLoading) return null;
  if (matches.isError) return <ErrorAlert error={matches.error} />;
  const withSuggestions = matches.data!.matches.filter((m) => m.suggestions.length > 0);
  if (withSuggestions.length === 0) return null;

  return (
    <section className="card" aria-label={t('topUpSources.title')} style={{ marginTop: 'var(--space-3)' }}>
      <h3 style={{ marginTop: 0 }}>{t('topUpSources.title')}</h3>
      <p className="small muted">{t('topUpSources.hint')}</p>
      {decide.isError && <ErrorAlert error={decide.error} />}
      {withSuggestions.map((m) => {
        const topUp = m.topUp;
        return (
          <div key={m.topUpId} style={{ marginTop: 'var(--space-2)' }}>
            <strong>
              {topUp
                ? t('topUpSources.topUp', {
                    amount: formatMoney(topUp.amount, card.currency, locale),
                    date: formatDate(topUp.date, locale),
                  })
                : t('topUpSources.title')}
            </strong>
            {m.suggestions.map((s) => {
              const confirmed = s.decision === 'CONFIRMED';
              const rejected = s.decision === 'REJECTED';
              return (
                <div key={s.transactionId} className="small" style={{ marginTop: 'var(--space-1)' }}>
                  {t('topUpSources.bank', {
                    date: s.date ? formatDate(s.date, locale) : '',
                    description: s.description ?? '',
                  })}{' '}
                  {confirmed && <span className="badge badge--positive">{t('topUpSources.confirmed')}</span>}
                  {rejected && <span className="badge badge--neutral">{t('topUpSources.rejected')}</span>}
                  <div className="muted">{t(KIND_HINT[s.kind])}</div>
                  {writable && (
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      {!confirmed && (
                        <Button
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ topUpId: m.topUpId, bankTransactionId: s.transactionId, decision: 'CONFIRMED' })}
                        >
                          {t('topUpSources.confirm')}
                        </Button>
                      )}
                      {!rejected && (
                        <Button
                          variant="secondary"
                          disabled={decide.isPending}
                          onClick={() => decide.mutate({ topUpId: m.topUpId, bankTransactionId: s.transactionId, decision: 'REJECTED' })}
                        >
                          {t('topUpSources.reject')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
