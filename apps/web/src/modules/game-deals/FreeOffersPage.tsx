import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../lib/format';
import { EmptyState, QueryState } from '../../ui';
import { listFreeOffers, type FreeOfferView } from './api';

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
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('empty')} />
          ) : (
            <div className="card table-wrap section-gap-sm">
              <table aria-label={t('listLabel')}>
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
          )
        }
      </QueryState>
    </>
  );
}

function OfferRow({ offer }: { offer: FreeOfferView }) {
  const { t } = useTranslation('gameDeals');
  const eligibility =
    offer.eligibility.status === 'eligible'
      ? t('eligibility.eligible')
      : t(`eligibility.reasons.${offer.eligibility.reason}`);

  return (
    <tr>
      <td>
        <a href={offer.url} target="_blank" rel="noreferrer" aria-label={t('openOffer', { title: offer.title })}>
          {offer.title}
        </a>
      </td>
      <td>{t(`kinds.${offer.kind}`)}</td>
      <td>{offer.endsAt ? formatDate(offer.endsAt) : t('noEnd')}</td>
      <td>
        <span className={offer.eligibility.status === 'eligible' ? 'badge' : 'badge muted'}>{eligibility}</span>
      </td>
    </tr>
  );
}
