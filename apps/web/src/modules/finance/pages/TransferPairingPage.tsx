import { canWrite } from '../../../lib/permissions';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me, type PairSide, type TransferCandidates } from '../../../lib/api';
import { formatDate, formatMoney, formatRate, signOf } from '../../../lib/format';
import { Badge, Button, Checkbox, ErrorAlert, Alert, Loading, SelectField, useFocusOnOpen, problemMessage } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Emparelhar transferências entre contas. O sistema só propõe; nada é ligado
 * sem confirmação. Ao confirmar, as duas transações originais ficam canceladas
 * (com histórico) e passa a existir uma única transferência, que não conta como
 * despesa nem como receita.
 */
export function TransferPairingPage({ me }: { me: Me }) {
  const { t } = useTranslation('transfers');
  const locale = me.household.locale;
  // Confirming a pair writes on the server (ADR-0020): read-only members only see the candidates.
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  // The confirmed row leaves the list, and with it the focused button: the focus goes to the page heading.
  const title = useRef<HTMLHeadingElement>(null);
  const {
    data,
    isError,
    error: loadError,
  } = useQuery<TransferCandidates>({
    queryKey: queryKeys.transferCandidates.all,
    queryFn: () => api.get<TransferCandidates>('/finance/transfers/candidates'),
  });
  const [error, setError] = useState<string | null>(null);
  // Pair waiting for the explicit confirmation (UI-019): nothing is sent before it.
  const [confirming, setConfirming] = useState<string | null>(null);

  // Statement chosen per candidate; the oldest one owing is the starting point.
  const [statementChoice, setStatementChoice] = useState<Record<string, string>>({});

  const pair = useMutation({
    mutationFn: (v: { debit: string; credit: string; statementId?: string; allowExcess?: boolean }) =>
      api.post('/finance/transfers/pair', {
        debitTransactionId: v.debit,
        creditTransactionId: v.credit,
        statementId: v.statementId,
        allowExcess: v.allowExcess,
      }),
    onSuccess: () => {
      setError(null);
      // The pair is gone from the list: its confirmation must not reopen if the same key comes back (WEB-08-20).
      setConfirming(null);
      title.current?.focus();
      for (const queryKey of [
        queryKeys.transferCandidates.all,
        queryKeys.transactions.all,
        queryKeys.accounts.all,
        queryKeys.dashboard.all,
        queryKeys.reportMonthly.all,
        queryKeys.reportBalances.all,
        queryKeys.cards.all,
        queryKeys.statements.all,
        queryKeys.calendar.all,
        queryKeys.budget.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
    onError: (e) => setError(problemMessage(e)),
  });

  const side = (s: PairSide) => (
    <>
      <div>{s.description}</div>
      <div className="small muted">
        {formatDate(s.date, locale)} · {s.accountName}
      </div>
      <div className={signOf(s.amount) < 0 ? 'negative' : 'positive'}>{formatMoney(s.amount, s.currency, locale)}</div>
    </>
  );

  return (
    <>
      <div className="page-header">
        <h1 ref={title} tabIndex={-1}>
          {t('title')}
        </h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>
      {data && (
        <p className="small muted flush">
          {t('period', { from: formatDate(data.period.from, locale), to: formatDate(data.period.to, locale) })}
        </p>
      )}
      {error && <Alert>{error}</Alert>}
      <ErrorAlert error={loadError} />
      {data?.truncated && (
        <div className="alert alert--warning" role="alert">
          <p>
            <strong>{t('truncated.title')}</strong> {t('truncated.body', { limit: data.limit })}{' '}
            {data.candidates.length > 0 ? t('truncated.withPairs') : t('truncated.withoutPairs')} {t('truncated.narrow')}
          </p>
        </div>
      )}
      {!data ? (
        !isError && <Loading />
      ) : data.candidates.length === 0 ? (
        !data.truncated && (
          <div className="card empty">
            <p>{t('empty')}</p>
            {data.boundaryPairs ? <p className="small muted">{t('boundary', { pairs: data.boundaryPairs })}</p> : null}
            <p className="small muted">{data.crossCurrencyNote}</p>
          </div>
        )
      ) : (
        <div className="stack">
          {data.candidates.map((c) => (
            <div className="card" key={`${c.debit.transactionId}-${c.credit.transactionId}`}>
              <div className="spread">
                <div>
                  {c.crossCurrency && (
                    <Badge tone="info">{t('crossCurrency', { rate: c.impliedRate ? formatRate(c.impliedRate) : '' })}</Badge>
                  )}{' '}
                  {c.ambiguous && <Badge tone="warning">{t('ambiguous')}</Badge>}
                </div>
              </div>
              <div className="grid grid--stats pairing-stats">
                <div>
                  <div className="stat__label">{t('from')}</div>
                  {side(c.debit)}
                </div>
                <div>
                  <div className="stat__label">{t('to')}</div>
                  {side(c.credit)}
                </div>
              </div>
              {writable &&
                (c.cardPayment ? (
                  <CardPaymentConfirm
                    option={c.cardPayment}
                    locale={locale}
                    currency={c.credit.currency}
                    selected={statementChoice[c.credit.transactionId] ?? c.cardPayment.suggestedStatementId ?? ''}
                    onSelect={(id) => setStatementChoice({ ...statementChoice, [c.credit.transactionId]: id })}
                    pending={pair.isPending}
                    onConfirm={(statementId, allowExcess) =>
                      pair.mutate({ debit: c.debit.transactionId, credit: c.credit.transactionId, statementId, allowExcess })
                    }
                  />
                ) : (
                  <div className="pairing-action">
                    {/* The button stays: the warning takes the focus when it opens, and the focus returns here when it closes. */}
                    <Button disabled={pair.isPending} onClick={() => setConfirming(pairKey(c))}>
                      {t('confirmTransfer')}
                    </Button>
                    {confirming === pairKey(c) && (
                      <PairingConfirm
                        pending={pair.isPending}
                        onCancel={() => setConfirming(null)}
                        onConfirm={() => pair.mutate({ debit: c.debit.transactionId, credit: c.credit.transactionId })}
                      />
                    )}
                  </div>
                ))}
            </div>
          ))}
          {data.boundaryPairs ? <p className="small muted">{t('boundary', { pairs: data.boundaryPairs })}</p> : null}
          <p className="small muted">{data.crossCurrencyNote}</p>
        </div>
      )}
    </>
  );
}

const pairKey = (c: TransferCandidates['candidates'][number]) => `${c.debit.transactionId}-${c.credit.transactionId}`;

/**
 * Consequences shown before pairing (UI-019, decision D11 option A). Pairing cancels the two
 * originals, so the person is told where it can be undone (FIN-019, FIN-050).
 */
function PairingConfirm({ pending, onConfirm, onCancel }: { pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useTranslation('transfers');
  // The focus goes to the warning, not to the pairing button: pairing cancels two transactions.
  const warning = useRef<HTMLDivElement>(null);
  useFocusOnOpen(warning);
  return (
    <div ref={warning} tabIndex={-1} className="alert alert--warning" role="alert">
      <p>{t('pairingWarning')}</p>
      <p>{t('noUndo')}</p>
      <div className="row">
        <Button disabled={pending} onClick={onConfirm}>
          {t('pair')}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}

/** Money arriving on a card pays a statement (decision C6-A): the person confirms which one. */
function CardPaymentConfirm({
  option,
  locale,
  currency,
  selected,
  onSelect,
  pending,
  onConfirm,
}: {
  option: NonNullable<TransferCandidates['candidates'][number]['cardPayment']>;
  locale: string;
  currency: string;
  selected: string;
  onSelect: (id: string) => void;
  pending: boolean;
  onConfirm: (statementId: string | undefined, allowExcess: boolean | undefined) => void;
}) {
  const { t } = useTranslation('transfers');
  const [allowExcess, setAllowExcess] = useState(false);
  const [asking, setAsking] = useState(false);
  const owes = option.statements.length > 0;
  return (
    <div className="pairing-action">
      {owes ? (
        <SelectField label={t('cardPayment.select', { card: option.cardName })} value={selected} onChange={onSelect}>
          {option.statements.map((s) => (
            <option key={s.id} value={s.id}>
              {t('cardPayment.closing', {
                closing: formatDate(s.closingDate, locale),
                outstanding: formatMoney(s.outstanding, currency, locale),
              })}
            </option>
          ))}
        </SelectField>
      ) : (
        <p className="small muted">{t('cardPayment.noStatements', { card: option.cardName })}</p>
      )}
      <Checkbox label={t('cardPayment.allowExcess')} checked={allowExcess} onChange={setAllowExcess} />
      {/* The button stays, as in the transfer pairing: the warning takes the focus and the focus returns here. */}
      <Button disabled={pending || (owes ? !selected : !allowExcess)} onClick={() => setAsking(true)}>
        {t('cardPayment.confirm')}
      </Button>
      {asking && (
        <PairingConfirm
          pending={pending}
          onCancel={() => setAsking(false)}
          onConfirm={() => onConfirm(owes ? selected : undefined, allowExcess || undefined)}
        />
      )}
    </div>
  );
}
