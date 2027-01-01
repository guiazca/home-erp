import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Me } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { canWrite } from '../../lib/permissions';
import { Alert, Button, EmptyState, ErrorAlert, QueryState } from '../../ui';
import { listFreeOffers, setClaimed, type FreeOffersResponse, type FreeOfferView, type StoreStatus } from './api';
import { queryKeys } from '../../lib/query-keys';

/** Lista das ofertas grátis ativas: abrir a loja para resgatar e marcar o que já foi resgatado. */
export function FreeOffersPage({ me }: { me: Me }) {
  const { t } = useTranslation('gameDeals');
  const offers = useQuery({ queryKey: queryKeys.gameDeals.freeOffers(), queryFn: listFreeOffers });

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>

      <QueryState query={offers}>
        {({ offers: list, ...read }) => (
          <>
            <StoreRead {...read} />
            <StoreStatuses stores={read.stores} />
            {list.length > 0 && (
              <div className="card table-wrap table-wrap--reflow section-gap-sm">
                <table className="table--reflow" aria-label={t('listLabel')}>
                  <thead>
                    <tr>
                      <th scope="col">{t('columns.game')}</th>
                      <th scope="col">{t('columns.kind')}</th>
                      <th scope="col">{t('columns.ends')}</th>
                      <th scope="col">{t('columns.eligibility')}</th>
                      <th scope="col">
                        <span className="visually-hidden">{t('columns.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((offer) => (
                      <OfferRow key={offer.key} offer={offer} writable={canWrite(me)} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {/* Without a successful read nobody knows whether there are offers. */}
            {list.length === 0 && read.lastReadAt !== null && !read.readFailed && <EmptyState title={t('empty')} />}
          </>
        )}
      </QueryState>
    </>
  );
}

/** Quando a loja foi lida, para uma lista vazia ou antiga não passar por atual. */
function StoreRead({ lastReadAt, readFailed, noOffers }: Omit<FreeOffersResponse, 'offers'>) {
  const { t } = useTranslation('gameDeals');
  const when = lastReadAt && formatDateTime(lastReadAt);

  if (readFailed) return <Alert tone="warning">{when ? t('read.failedSince', { when }) : t('read.failed')}</Alert>;
  if (noOffers) return <p className="muted small">{when ? t('read.noOffersSince', { when }) : t('read.noOffers')}</p>;
  return <p className="muted small">{when ? t('read.last', { when }) : t('read.never')}</p>;
}

/** Cada loja com a sua última leitura: uma lista pode estar atual numa loja e antiga noutra. */
function StoreStatuses({ stores }: { stores: StoreStatus[] }) {
  const { t } = useTranslation('gameDeals');
  if (stores.length === 0) return null;

  return (
    <ul className="muted small" aria-label={t('stores.label')}>
      {stores.map((store) => {
        const when = store.lastReadAt && formatDateTime(store.lastReadAt);
        const line = store.readFailed
          ? t('stores.failed')
          : store.noOffers
            ? t('stores.noOffers', { when })
            : when
              ? t('stores.last', { when })
              : t('stores.never');
        return (
          <li key={store.supplier}>
            {t(`stores.names.${store.supplier}`, { defaultValue: store.supplier })}: {line}
          </li>
        );
      })}
    </ul>
  );
}

function OfferRow({ offer, writable }: { offer: FreeOfferView; writable: boolean }) {
  const { t } = useTranslation('gameDeals');
  const { eligibility } = offer;

  return (
    <tr>
      <td data-label={t('columns.game')}>
        <a href={offer.url} target="_blank" rel="noreferrer" aria-label={t('openOffer', { title: offer.title })}>
          {offer.title}
        </a>
      </td>
      <td data-label={t('columns.kind')}>{t(`kinds.${offer.kind}`)}</td>
      <td data-label={t('columns.ends')}>{offer.endsAt ? formatDateTime(offer.endsAt) : t('noEnd')}</td>
      <td data-label={t('columns.eligibility')}>
        {eligibility.status === 'eligible' ? (
          <span className="badge">{t('eligibility.eligible')}</span>
        ) : (
          <>
            <span className="badge muted">{t(`eligibility.reasons.${eligibility.reason}`)}</span>
            <div className="muted small">{t(`eligibility.explanations.${eligibility.reason}`)}</div>
          </>
        )}
      </td>
      <td>
        <OfferActions offer={offer} writable={writable} />
      </td>
    </tr>
  );
}

function OfferActions({ offer, writable }: { offer: FreeOfferView; writable: boolean }) {
  const { t } = useTranslation('gameDeals');
  const queryClient = useQueryClient();
  const claimable = offer.eligibility.status === 'eligible';
  const owned = offer.eligibility.status === 'blocked' && offer.eligibility.reason === 'already-owned';
  const mark = useMutation({
    mutationFn: () => setClaimed(offer.key, !owned),
    // Also on failure: the offer may have left the list meanwhile.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.gameDeals.all }),
  });

  return (
    <>
      {claimable && (
        <>
          <a
            className="button"
            href={offer.url}
            target="_blank"
            rel="noreferrer"
            aria-label={t('actions.claimFor', { title: offer.title })}
          >
            {t('actions.claim')}
          </a>{' '}
        </>
      )}
      {writable && (claimable || owned) && (
        <Button
          variant="secondary"
          disabled={mark.isPending}
          onClick={() => mark.mutate()}
          aria-label={t(owned ? 'actions.unmarkFor' : 'actions.markFor', { title: offer.title })}
        >
          {t(owned ? 'actions.unmark' : 'actions.mark')}
        </Button>
      )}
      <ErrorAlert error={mark.error} />
    </>
  );
}
