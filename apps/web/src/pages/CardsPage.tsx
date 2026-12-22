import { Alert, Button, DecimalInput, ErrorAlert, SelectField, TextField, UnsavedChangesGuard, useIsDirty } from '../ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Account, type CardSummary, type Me } from '../lib/api';
import { StatusBadge } from '../lib/StatusBadge';
import { PersonSelect } from '../lib/people';
import { formatMoney, signOf } from '../lib/format';
import { amountRule, toApiDecimal } from '../lib/amount';
import { CardRefundForm, UnassignedMovements } from './CardTools';
import { canWrite } from '../lib/permissions';
import { CardPaymentForm } from './CardPaymentForm';
import { StatementList } from './StatementList';
import { CardActions } from './CardActions';

export function CardsPage({ me }: { me: Me }) {
  const { t } = useTranslation('cards');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [refundCardId, setRefundCardId] = useState<string | null>(null);
  // Archived cards keep their debt payable, so paying is offered for them too.
  const [paying, setPaying] = useState<{ cardId: string; statementId?: string } | null>(null);

  const cardsQuery = useQuery<CardSummary[]>({
    queryKey: ['cards'],
    queryFn: () => api.get<CardSummary[]>('/cards'),
  });
  const { data: cards, isLoading } = cardsQuery;
  const accountsQuery = useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: () => api.get<Account[]>('/accounts'),
    select: (list) => list.filter((a) => a.status === 'ACTIVE'),
  });
  const { data: accounts } = accountsQuery;

  const [name, setName] = useState('');
  const [closingDay, setClosingDay] = useState('25');
  const [dueDay, setDueDay] = useState('8');
  const [creditLimit, setCreditLimit] = useState('');
  const [currency, setCurrency] = useState(me.preferences?.currency ?? me.household.baseCurrency);
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [holderPersonId, setHolder] = useState('');

  const create = useMutation({
    mutationFn: () =>
      api.post('/cards', {
        name,
        currency,
        // eslint-disable-next-line no-restricted-syntax -- dia do mês, não é montante
        closingDay: Number(closingDay),
        // eslint-disable-next-line no-restricted-syntax -- dia do mês, não é montante
        dueDay: Number(dueDay),
        creditLimit: creditLimit ? toApiDecimal(creditLimit, amountRule(currency)) : undefined,
        paymentAccountId: paymentAccountId || undefined,
        holderPersonId: holderPersonId || undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cards'] });
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
      setName('');
    },
  });

  const error = create.error instanceof ApiError ? create.error.problem : null;

  const dirty = useIsDirty([name, closingDay, dueDay, creditLimit, currency, paymentAccountId, holderPersonId]);
  if (isLoading) return <div className="empty">{t('loading')}</div>;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {canWrite(me) && (
          <Button variant={showForm ? 'secondary' : 'primary'} onClick={() => setShowForm(!showForm)}>
            {showForm ? t('cancel') : t('newCard')}
          </Button>
        )}
      </div>

      {showForm && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
          <form
            className="card"
            style={{ marginBottom: 'var(--space-5)' }}
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            {error && <Alert>{error.detail ?? error.title}</Alert>}
            <div className="form-row">
              <TextField label={t('form.name')} value={name} onChange={setName} required />
              <TextField
                label={t('form.closingDay')}
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={setClosingDay}
                required
              />
              <TextField
                label={t('form.dueDay')}
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={setDueDay}
                required
              />
              <TextField
                label={t('form.currency')}
                value={currency}
                onChange={(v) => setCurrency(v.toUpperCase())}
                maxLength={3}
                required
                pattern="[A-Za-z]{3}"
              />
              <div className="field">
                <label htmlFor="c-limit">{t('form.limit')}</label>
                <DecimalInput
                  id="c-limit"
                  value={creditLimit}
                  onChange={setCreditLimit}
                  rule={amountRule(currency)}
                  placeholder={t('form.limitPlaceholder')}
                />
              </div>
              <PersonSelect label={t('form.holder')} value={holderPersonId} onChange={setHolder} />
              <SelectField label={t('form.paymentAccount')} value={paymentAccountId} onChange={setPaymentAccountId}>
                <option value="">{t('form.noPaymentAccount')}</option>
                {accounts
                  ?.filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </SelectField>
            </div>
            <Button type="submit" busy={create.isPending} busyLabel={t('form.creating')}>
              {t('form.create')}
            </Button>
          </form>
        </>
      )}

      {accountsQuery.isError && (
        <div className="card" style={{ marginBottom: 'var(--space-4)' }}>
          <ErrorAlert error={accountsQuery.error} />
        </div>
      )}
      {cardsQuery.isError ? (
        <div className="card">
          <ErrorAlert error={cardsQuery.error} />
        </div>
      ) : !cards || cards.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{t('empty.hint')}</p>
        </div>
      ) : (
        <div className="stack">
          {cards.map((card) => (
            <section className={`card${card.status !== 'ACTIVE' ? ' card--archived' : ''}`} key={card.id}>
              <div className="spread">
                <div>
                  <h2 style={{ margin: 0 }}>
                    {card.name} <StatusBadge status={card.status} masculine />
                  </h2>
                  <span className="small muted">
                    {t('card.closingInfo', { closingDay: card.closingDay, dueDay: card.dueDay, currency: card.currency })}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => setOpenCardId(openCardId === card.id ? null : card.id)}
                  aria-expanded={openCardId === card.id}
                >
                  {openCardId === card.id ? t('card.hideStatements') : t('card.showStatements')}
                </Button>
              </div>

              <CardActions card={card} accounts={accounts ?? []} writable={canWrite(me)} />
              {canWrite(me) && (
                <Button
                  variant="secondary"
                  style={{ marginTop: 'var(--space-2)', marginRight: 'var(--space-2)' }}
                  onClick={() => setPaying(paying?.cardId === card.id ? null : { cardId: card.id })}
                  aria-expanded={paying?.cardId === card.id}
                >
                  {t('card.pay')}
                </Button>
              )}
              {card.status === 'ACTIVE' && canWrite(me) && (
                <Button
                  variant="secondary"
                  style={{ marginTop: 'var(--space-2)' }}
                  onClick={() => setRefundCardId(refundCardId === card.id ? null : card.id)}
                  aria-expanded={refundCardId === card.id}
                >
                  {t('card.refund')}
                </Button>
              )}
              {paying?.cardId === card.id && (
                <CardPaymentForm
                  key={paying.statementId ?? 'oldest'}
                  card={card}
                  accounts={accounts ?? []}
                  locale={locale}
                  initialStatementId={paying.statementId}
                  onDone={() => setPaying(null)}
                  onCancel={() => setPaying(null)}
                />
              )}
              {refundCardId === card.id && (
                <CardRefundForm card={card} locale={locale} onClose={() => setRefundCardId(null)} />
              )}

              <div className="grid grid--stats" style={{ marginTop: 'var(--space-4)' }}>
                <div>
                  <div className="stat__label">{t('stats.totalDebt')}</div>
                  <div className="stat__value negative">{formatMoney(card.currentDebt, card.currency, locale)}</div>
                  <div className="small muted">{t('stats.totalDebtHint')}</div>
                </div>
                {signOf(card.creditBalance) > 0 && (
                  <div>
                    <div className="stat__label">{t('stats.creditBalance')}</div>
                    <div className="stat__value positive">{formatMoney(card.creditBalance, card.currency, locale)}</div>
                    <div className="stat__hint">{t('stats.creditBalanceHint')}</div>
                  </div>
                )}
                {card.creditLimit && (
                  <>
                    <div>
                      <div className="stat__label">{t('stats.limit')}</div>
                      <div className="stat__value">{formatMoney(card.creditLimit, card.currency, locale)}</div>
                    </div>
                    <div>
                      <div className="stat__label">{t('stats.available')}</div>
                      <div className="stat__value positive">
                        {formatMoney(card.availableLimit ?? '0', card.currency, locale)}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {openCardId === card.id && (
                <>
                  <StatementList
                    card={card}
                    locale={locale}
                    writable={canWrite(me)}
                    onPay={(statementId) => setPaying({ cardId: card.id, statementId })}
                  />
                  <UnassignedMovements card={card} locale={locale} writable={canWrite(me)} />
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
