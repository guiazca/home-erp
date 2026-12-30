import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../lib/format';
import { Alert, EmptyState, QueryState } from '../../ui';
import { listFreeOffers, type FreeOffersResponse, type FreeOfferView } from './api';

/** Lista das ofertas grátis ativas, com a indicação de quais podem ser resgatadas. */
export function FreeOffersPage() {
  const { t } = useTranslation('gameDeals');
  const offers = useQuery({ queryKey: ['game-deals', 'free-offers'], queryFn: listFreeOffers });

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
            {list.length > 0 && (
              <div className="card table-wrap table-wrap--reflow section-gap-sm">
                <table className="table--reflow" aria-label={t('listLabel')}>
                  <thead>
                    <tr>
                      <th scope="col">{t('columns.game')}</th>
                      <th scope="col">{t('columns.kind')}</th>
                      <th scope="col">{t('columns.ends')}</th>
                      <th scope="col">{t('columns.eligibility')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((offer) => (
                      <OfferRow key={offer.key} offer={offer} />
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

function OfferRow({ offer }: { offer: FreeOfferView }) {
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
    </tr>
  );
}
