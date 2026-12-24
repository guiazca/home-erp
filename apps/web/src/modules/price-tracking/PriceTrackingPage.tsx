import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { listObservations, listTrackedItems, type TrackedItemView } from './api';
import { ObservationsTable } from './ObservationsTable';
import { TargetEditor } from './TargetEditor';

/** Lista dos produtos acompanhados, o histórico do escolhido e a edição do preço-alvo. */
export function PriceTrackingPage() {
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
    <main>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>

      {items.isError && <p role="alert">{t('loadError')}</p>}
      {items.data && items.data.length === 0 && <p>{t('empty')}</p>}

      {items.data && items.data.length > 0 && (
        <table aria-label={t('listLabel')}>
          <thead>
            <tr>
              <th scope="col">{t('columns.product')}</th>
              <th scope="col">{t('columns.price')}</th>
              <th scope="col">{t('columns.target')}</th>
              <th scope="col">{t('columns.lastChecked')}</th>
              <th scope="col">
                <span className="sr-only">{t('columns.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.data.map((item) => (
              <ItemRow key={item.id} item={item} onHistory={() => setSelectedId(item.id)} />
            ))}
          </tbody>
        </table>
      )}

      {selected && (
        <section aria-label={selected.name ?? t('unnamed')}>
          <h2>{selected.name ?? t('unnamed')}</h2>
          {history.isError && <p role="alert">{t('historyLoadError')}</p>}
          {history.data && <ObservationsTable observations={history.data} />}
        </section>
      )}
    </main>
  );
}

function ItemRow({ item, onHistory }: { item: TrackedItemView; onHistory: () => void }) {
  const { t } = useTranslation('priceTracking');
  const [editing, setEditing] = useState(false);
  const name = item.name ?? t('unnamed');
  return (
    <tr>
      <td>{name}</td>
      <td>{item.lastPrice && item.currency ? `${item.lastPrice} ${item.currency}` : t('notChecked')}</td>
      <td>{item.targetPrice && item.targetCurrency ? `${item.targetPrice} ${item.targetCurrency}` : t('noTarget')}</td>
      <td>{item.lastCheckedAt ? new Date(item.lastCheckedAt).toLocaleString('pt-PT') : t('notChecked')}</td>
      <td>
        <button type="button" onClick={onHistory} aria-label={t('viewHistory', { name })}>
          {t('history')}
        </button>{' '}
        {item.currency === null && <span>{t('target.needsCheck')}</span>}
        {item.currency !== null && !editing && (
          <button type="button" onClick={() => setEditing(true)} aria-label={t('target.setFor', { name })}>
            {t('target.set')}
          </button>
        )}
        {item.currency !== null && editing && <TargetEditor item={item} onDone={() => setEditing(false)} />}
      </td>
    </tr>
  );
}
