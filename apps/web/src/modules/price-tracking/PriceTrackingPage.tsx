import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Me } from '../../lib/api';
import { formatDateTime, formatMoney } from '../../lib/format';
import { canWrite } from '../../lib/permissions';
import { Button, EmptyState, QueryState } from '../../ui';
import { listObservations, listTrackedItems, type TrackedItemView } from './api';
import { AlertsPanel } from './AlertsPanel';
import { ObservationsTable } from './ObservationsTable';
import { PriceChart } from './PriceChart';
import { TargetEditor } from './TargetEditor';

/** Lista dos produtos acompanhados, o histórico do escolhido e a edição do preço-alvo. */
export function PriceTrackingPage({ me }: { me: Me }) {
  const { t } = useTranslation('priceTracking');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const items = useQuery({ queryKey: ['price-tracking', 'items'], queryFn: listTrackedItems });
  const history = useQuery({
    queryKey: ['price-tracking', 'observations', selectedId],
    queryFn: () => listObservations(selectedId as string),
    enabled: selectedId !== null,
  });
  const selected = items.data?.find((item) => item.id === selectedId) ?? null;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>

      <AlertsPanel items={items.data ?? []} writable={canWrite(me)} />

      <QueryState query={items}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <div className="card table-wrap section-gap-sm">
              <table aria-label={t('listLabel')}>
                <thead>
                  <tr>
                    <th scope="col">{t('columns.product')}</th>
                    <th scope="col">{t('columns.price')}</th>
                    <th scope="col">{t('columns.target')}</th>
                    <th scope="col">{t('columns.lastChecked')}</th>
                    <th scope="col">
                      <span className="visually-hidden">{t('columns.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((item) => (
                    <ItemRow key={item.id} item={item} writable={canWrite(me)} onHistory={() => setSelectedId(item.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </QueryState>

      {selected && (
        <section className="card section-gap-sm" aria-label={selected.name ?? t('unnamed')}>
          <h2>{selected.name ?? t('unnamed')}</h2>
          <QueryState query={history}>
            {(observations) => (
              <>
                <PriceChart observations={observations} targetPrice={selected.targetPrice} label={t('chartLabel')} />
                <ObservationsTable observations={observations} />
              </>
            )}
          </QueryState>
        </section>
      )}
    </>
  );
}

function ItemRow({ item, writable, onHistory }: { item: TrackedItemView; writable: boolean; onHistory: () => void }) {
  const { t } = useTranslation('priceTracking');
  const [editing, setEditing] = useState(false);
  const name = item.name ?? t('unnamed');
  return (
    <tr>
      <td>{name}</td>
      <td>{item.lastPrice && item.currency ? formatMoney(item.lastPrice, item.currency) : t('notChecked')}</td>
      <td>{item.targetPrice && item.targetCurrency ? formatMoney(item.targetPrice, item.targetCurrency) : t('noTarget')}</td>
      <td>
        <ReadStatus item={item} />
      </td>
      <td>
        <Button variant="secondary" onClick={onHistory} aria-label={t('viewHistory', { name })}>
          {t('history')}
        </Button>{' '}
        {writable && item.currency === null && <span className="small muted">{t('target.needsCheck')}</span>}
        {writable && item.currency !== null && !editing && (
          <Button variant="secondary" onClick={() => setEditing(true)} aria-label={t('target.setFor', { name })}>
            {t('target.set')}
          </Button>
        )}
        {writable && item.currency !== null && editing && (
          <TargetEditor item={item} currency={item.currency} onDone={() => setEditing(false)} />
        )}
      </td>
    </tr>
  );
}

/** Motivo guardado pelo servidor → chave do texto. Um motivo desconhecido usa o texto geral. */
const READ_STATUS_KEYS: Record<string, string> = {
  pending: 'readStatus.queued',
  deferred: 'readStatus.soon',
  'rate-limited': 'readStatus.rateLimited',
  challenge: 'readStatus.blocked',
  blocked: 'readStatus.blocked',
  'price-not-found': 'readStatus.noPrice',
  'currency-not-found': 'readStatus.noPrice',
  'no-product-data': 'readStatus.noPrice',
};

/** A data da última leitura e, por baixo, porque é que não há uma mais recente. */
function ReadStatus({ item }: { item: TrackedItemView }) {
  const { t } = useTranslation('priceTracking');
  const reason = item.lastFailureReason;
  const waiting = reason === 'pending' || reason === 'deferred';
  // Um produto em pausa não é lido: não se promete uma próxima leitura.
  const message = reason && !(waiting && item.status === 'PAUSED') ? t(READ_STATUS_KEYS[reason] ?? 'readStatus.failed') : null;
  return (
    <>
      {item.lastCheckedAt ? formatDateTime(item.lastCheckedAt) : !message && t('notChecked')}
      {message && <div className="small muted">{message}</div>}
    </>
  );
}
