import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDateTime, formatMoney } from '../../lib/format';
import { Button, ErrorAlert, QueryState } from '../../ui';
import { listAlerts, markAlertRead, MAX_LISTED_ALERTS, type PriceAlert, type TrackedItemView } from './api';
import { queryKeys } from '../../lib/query-keys';

/**
 * Alertas de redução de preço e de alcance do preço-alvo, mais recentes primeiro.
 * Só mostra e marca como lidos; a decisão de alertar é da API (ADR-0053).
 */
export function AlertsPanel({ items, writable }: { items: TrackedItemView[]; writable: boolean }) {
  const { t } = useTranslation('priceTracking');
  const alerts = useQuery({ queryKey: queryKeys.priceTracking.alerts(), queryFn: listAlerts });

  return (
    <section className="card section-gap-sm" aria-labelledby="price-alerts-title">
      <h2 id="price-alerts-title">{t('alerts.title')}</h2>
      <QueryState query={alerts}>
        {(list) =>
          list.length === 0 ? (
            <p className="muted small flush">{t('alerts.empty')}</p>
          ) : (
            <>
              <ul className="stack-list" aria-label={t('alerts.listLabel')}>
                {list.map((alert) => (
                  <AlertEntry key={alert.id} alert={alert} name={nameOf(items, alert.itemId, t('unnamed'))} writable={writable} />
                ))}
              </ul>
              {list.length >= MAX_LISTED_ALERTS && (
                <p className="muted small flush">{t('alerts.onlyRecent', { count: MAX_LISTED_ALERTS })}</p>
              )}
            </>
          )
        }
      </QueryState>
    </section>
  );
}

function nameOf(items: TrackedItemView[], itemId: string, fallback: string): string {
  return items.find((item) => item.id === itemId)?.name ?? fallback;
}

function AlertEntry({ alert, name, writable }: { alert: PriceAlert; name: string; writable: boolean }) {
  const { t } = useTranslation('priceTracking');
  const queryClient = useQueryClient();
  const read = useMutation({
    mutationFn: () => markAlertRead(alert.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.priceTracking.alerts() }),
  });

  return (
    <li className="row-between">
      <span>
        <strong>{name}</strong> · {t(`alerts.reason.${alert.reason}`)} · {formatMoney(alert.price, alert.currency)}
        <br />
        <span className="small muted">{formatDateTime(alert.createdAt)}</span>
      </span>
      <span>
        {alert.readAt === null && <span className="small muted">{t('alerts.unread')}</span>}{' '}
        {writable && alert.readAt === null && (
          <Button
            variant="secondary"
            onClick={() => read.mutate()}
            disabled={read.isPending}
            aria-label={t('alerts.markReadFor', { name })}
          >
            {t('alerts.markRead')}
          </Button>
        )}
        <ErrorAlert error={read.error} />
      </span>
    </li>
  );
}
