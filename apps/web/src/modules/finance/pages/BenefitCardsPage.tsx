import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import { PersonSelect, personName, usePeople } from '../../../lib/people';
import { type BenefitOverview } from '../../../lib/benefits';
import { formatDate, formatMoney, isNegative, signOf } from '../../../lib/format';
import { StatusBadge } from '../../../lib/StatusBadge';
import { BenefitReport } from './BenefitReport';
import { Button, ErrorAlert } from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { CardForm } from './BenefitCardForm';
import { CardDetail } from './BenefitCardDetail';
import type { Action } from './benefit-action';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Cartões alimentação/refeição (ADR-0017). Saldo próprio, separado do dinheiro
 * no banco. Todos os valores vêm calculados pela API; este ecrã só apresenta.
 */

export function BenefitCardsPage({ me }: { me: Me }) {
  const { t } = useTranslation('benefits');
  const locale = me.household.locale;
  const writable = canWrite(me);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<Action>(null);
  /** View filter only: everyone in the household can see every card. */
  const [personId, setPersonId] = useState('');

  const overview = useQuery<BenefitOverview>({
    queryKey: queryKeys.benefitCards.list(personId),
    queryFn: () => api.get<BenefitOverview>(`/finance/benefit-cards${personId ? `?holderPersonId=${personId}` : ''}`),
  });
  const people = usePeople();

  const cards = overview.data?.cards ?? [];
  const selected = cards.find((c) => c.id === selectedId) ?? null;
  const holderName = (id: string | null) => personName(people.data, id);
  const money = (value: string, currency: string) => formatMoney(value, currency, locale);

  if (overview.isLoading) return <div className="empty">{t('loading')}</div>;
  if (overview.isError) return <ErrorAlert error={overview.error} />;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {writable && (
          <Button variant={creating ? 'secondary' : 'primary'} onClick={() => setCreating(!creating)} aria-expanded={creating}>
            {t('newCard')}
          </Button>
        )}
      </div>

      <div className="form-row">
        <PersonSelect
          label={t('list.viewCardsOf')}
          value={personId}
          onChange={(v) => {
            setPersonId(v);
            setSelectedId(null);
          }}
          emptyLabel={t('list.allFamily')}
        />
      </div>

      {writable && creating && <CardForm me={me} onDone={() => setCreating(false)} />}

      {cards.length === 0 ? (
        <div className="card empty">
          <p>{personId ? t('list.emptyPerson') : t('list.empty')}</p>
          <p className="small">{t('list.emptyHint')}</p>
        </div>
      ) : (
        <div className="stack">
          <section className="grid grid--stats">
            {overview.data!.totalsByCurrency.map((total) => (
              <div className="card" key={total.currency}>
                <div className="stat__label">{t('list.totalLabel', { currency: total.currency })}</div>
                <div className="stat__value">{money(total.balance, total.currency)}</div>
                <div className="stat__hint">{t('list.totalHint')}</div>
              </div>
            ))}
          </section>

          <section className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('list.card')}</th>
                  {/* O saldo vem logo a seguir ao nome: visível sem scroll no telemóvel. */}
                  <th className="num">{t('list.balance')}</th>
                  <th>{t('list.holder')}</th>
                  <th className="num">{t('list.toppedUpMonth')}</th>
                  <th className="num">{t('list.spentMonth')}</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((card) => (
                  <tr key={card.id} className={card.status !== 'ACTIVE' ? 'row--archived' : undefined}>
                    <td>
                      <Button
                        variant="secondary"
                        aria-pressed={card.id === selectedId}
                        onClick={() => {
                          setSelectedId(card.id === selectedId ? null : card.id);
                          setAction(null);
                        }}
                      >
                        {card.name}
                        {card.lastFour ? ` •••• ${card.lastFour}` : ''}
                      </Button>{' '}
                      <StatusBadge status={card.status} masculine />
                      {card.issuerName && <div className="small muted">{card.issuerName}</div>}
                    </td>
                    <td className={`num ${isNegative(card.balance) ? 'negative' : ''}`}>
                      <strong>{money(card.balance, card.currency)}</strong>
                      {isNegative(card.balance) && <div className="small">{t('list.negativeBalance')}</div>}
                      {card.validity.scheduled.map((s) => (
                        <div
                          key={s.validUntil}
                          className={`small ${card.validity.expiringSoon.some((e) => e.validUntil === s.validUntil) ? 'negative' : 'muted'}`}
                        >
                          {t('list.validUntil', { amount: money(s.amount, card.currency), date: formatDate(s.validUntil, locale) })}
                        </div>
                      ))}
                      {signOf(card.validity.expired) !== 0 && (
                        <div className="small negative">{t('list.expired', { amount: money(card.validity.expired, card.currency) })}</div>
                      )}
                    </td>
                    <td className="muted">{holderName(card.holderPersonId)}</td>
                    <td className="num">
                      {money(card.month.topUps, card.currency)}
                      {card.expectedTopUp && (
                        <div className="small muted">
                          {t('list.expected', { amount: money(card.expectedTopUp.amount, card.currency) })}
                          {card.expectedTopUp.day ? t('list.expectedDay', { day: card.expectedTopUp.day }) : ''}
                        </div>
                      )}
                    </td>
                    <td className="num">{money(card.month.spent, card.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {selected && <CardDetail key={selected.id} me={me} card={selected} action={action} setAction={setAction} writable={writable} />}

          <BenefitReport me={me} personId={personId} />

          {overview.data!.monthByCategory.length > 0 && (
            <section className="card table-wrap">
              <h2>{t('list.byCategory')}</h2>
              <table>
                <tbody>
                  {overview.data!.monthByCategory.map((c) => (
                    <tr key={`${c.categoryId}-${c.currency}`}>
                      <td>{c.name}</td>
                      <td className="num">{money(c.amount, c.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}
    </>
  );
}
