import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Me, type PairSide, type TransferCandidates } from '../lib/api';
import { formatDate, formatMoney } from '../lib/format';
import { ErrorAlert, Loading, SelectField, TextField } from '../ui';

/**
 * Emparelhar transferências entre contas. O sistema só propõe; nada é ligado
 * sem confirmação. Ao confirmar, as duas transações originais ficam canceladas
 * (com histórico) e passa a existir uma única transferência, que não conta como
 * despesa nem como receita.
 */
export function TransferPairingPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  // Empty dates mean the API default: the last 60 days.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data, isError, error: loadError } = useQuery<TransferCandidates>({
    queryKey: ['transfer-candidates', from, to],
    queryFn: () => {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString();
      return api.get<TransferCandidates>(`/transfers/candidates${qs ? `?${qs}` : ''}`);
    },
  });
  const [error, setError] = useState<string | null>(null);
  // Pair waiting for the explicit confirmation (UI-019): nothing is sent before it.
  const [confirming, setConfirming] = useState<string | null>(null);

  // Statement chosen per candidate; the oldest one owing is the starting point.
  const [statementChoice, setStatementChoice] = useState<Record<string, string>>({});

  const pair = useMutation({
    mutationFn: (v: { debit: string; credit: string; statementId?: string; allowExcess?: boolean }) =>
      api.post('/transfers/pair', {
        debitTransactionId: v.debit,
        creditTransactionId: v.credit,
        statementId: v.statementId,
        allowExcess: v.allowExcess,
      }),
    onSuccess: () => {
      setError(null);
      for (const key of ['transfer-candidates', 'transactions', 'accounts', 'dashboard', 'report-monthly', 'report-balances', 'cards', 'statements', 'calendar']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
    onError: (e) => setError(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'Erro ao emparelhar.'),
  });

  const side = (s: PairSide) => (
    <>
      <div>{s.description}</div>
      <div className="small muted">
        {formatDate(s.date, locale)} · {s.accountName}
      </div>
      <div className={Number(s.amount) < 0 ? 'negative' : 'positive'}>{formatMoney(s.amount, s.currency, locale)}</div>
    </>
  );

  return (
    <>
      <div className="page-header">
        <h1>Emparelhar transferências</h1>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Um débito numa conta e um crédito noutra que parecem a mesma transferência. Confirme só os que forem mesmo
        transferências suas: deixam de contar como despesa e receita.
      </p>
      <div className="row" style={{ alignItems: 'flex-end', marginBottom: 'var(--space-3)' }}>
        <TextField label="De" type="date" value={from} onChange={setFrom} />
        <TextField label="Até" type="date" value={to} onChange={setTo} />
        {(from || to) && (
          <button className="secondary" onClick={() => { setFrom(''); setTo(''); }}>
            Últimos 60 dias
          </button>
        )}
      </div>
      {data && (
        <p className="small muted" style={{ marginTop: 0 }}>
          Período analisado: {formatDate(data.period.from, locale)} a {formatDate(data.period.to, locale)}
        </p>
      )}
      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      <ErrorAlert error={loadError} />
      {data?.truncated && (
        <div className="alert alert--warning" role="alert">
          <p>
            <strong>Análise incompleta.</strong> Este período, ou as datas logo antes e depois dele, tem mais de {data.limit}{' '}
            movimentos, e nem todos foram analisados.{' '}
            {data.candidates.length > 0
              ? 'Os pares listados são reais, mas podem faltar outros.'
              : 'Nenhum par foi encontrado nos movimentos analisados, mas isso não prova que não há transferências.'}{' '}
            Escolha um período mais curto para analisar tudo.
          </p>
        </div>
      )}
      {!data ? (
        !isError && <Loading />
      ) : data.candidates.length === 0 ? (
        !data.truncated && (
          <div className="card empty">
            <p>Não há transferências por emparelhar neste período.</p>
            {data.boundaryPairs ? (
              <p className="small muted">
                {data.boundaryPairs} par(es) liga(m) este período a movimentos de fora dele: não aparecem aqui. Alargue o período
                para os ver.
              </p>
            ) : null}
            <p className="small muted">{data.crossCurrencyNote}</p>
          </div>
        )
      ) : (
        <div className="stack">
          {data.candidates.map((c) => (
            <div className="card" key={`${c.debit.transactionId}-${c.credit.transactionId}`}>
              <div className="spread">
                <div>
                  {c.crossCurrency && <span className="badge badge--info">Câmbio · taxa efetiva {c.impliedRate?.replace(/0+$/, '')}</span>}{' '}
                  {c.ambiguous && <span className="badge badge--warning">Ambíguo: há mais do que um par possível</span>}
                </div>
              </div>
              <div className="grid grid--stats" style={{ marginTop: 'var(--space-3)' }}>
                <div>
                  <div className="stat__label">Saiu de</div>
                  {side(c.debit)}
                </div>
                <div>
                  <div className="stat__label">Entrou em</div>
                  {side(c.credit)}
                </div>
              </div>
              {c.cardPayment ? (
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
                <div style={{ marginTop: 'var(--space-3)' }}>
                  {confirming === pairKey(c) ? (
                    <PairingConfirm
                      pending={pair.isPending}
                      onCancel={() => setConfirming(null)}
                      onConfirm={() => pair.mutate({ debit: c.debit.transactionId, credit: c.credit.transactionId })}
                    />
                  ) : (
                    <button disabled={pair.isPending} onClick={() => setConfirming(pairKey(c))}>
                      Confirmar: é uma transferência
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          {data.boundaryPairs ? (
            <p className="small muted">
              {data.boundaryPairs} par(es) liga(m) este período a movimentos de fora dele: não aparecem aqui. Alargue o período
              para os ver.
            </p>
          ) : null}
          <p className="small muted">{data.crossCurrencyNote}</p>
        </div>
      )}
    </>
  );
}

const pairKey = (c: TransferCandidates['candidates'][number]) => `${c.debit.transactionId}-${c.credit.transactionId}`;

/**
 * Consequences shown before pairing (UI-019, decision D11 option A). Pairing cancels the two
 * originals; the application cannot undo it, so the person is told how the movements come back.
 */
function PairingConfirm({ pending, onConfirm, onCancel }: { pending: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="alert alert--warning" role="alert">
      <p>
        Ao emparelhar, as duas transações originais ficam canceladas e deixam de aparecer na lista, na pesquisa e na exportação.
        Fica uma única transferência, que não conta como despesa nem como receita.
      </p>
      <p>
        Não há desemparelhamento na aplicação: para recuperar os movimentos, tem de os registar de novo à mão ou voltar a
        importar os ficheiros, o que cria movimentos novos.
      </p>
      <div className="row">
        <button disabled={pending} onClick={onConfirm}>
          Emparelhar
        </button>
        <button className="secondary" disabled={pending} onClick={onCancel}>
          Cancelar
        </button>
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
  const [allowExcess, setAllowExcess] = useState(false);
  const [asking, setAsking] = useState(false);
  const owes = option.statements.length > 0;
  return (
    <div style={{ marginTop: 'var(--space-3)' }}>
      {owes ? (
        <SelectField label={`Fatura paga (${option.cardName})`} value={selected} onChange={onSelect}>
          {option.statements.map((s) => (
            <option key={s.id} value={s.id}>
              Fecho {formatDate(s.closingDate, locale)} · em aberto {formatMoney(s.outstanding, currency, locale)}
            </option>
          ))}
        </SelectField>
      ) : (
        <p className="small muted">
          O cartão {option.cardName} não tem faturas em dívida. Se este dinheiro é um pagamento antecipado, confirme-o
          abaixo; se é uma devolução, deixe os dois movimentos como estão.
        </p>
      )}
      <label className="row small">
        <input type="checkbox" style={{ width: 'auto' }} checked={allowExcess} onChange={(e) => setAllowExcess(e.target.checked)} />
        Aceito que o que a fatura não pedir fique como saldo a favor
      </label>
      {asking ? (
        <PairingConfirm
          pending={pending}
          onCancel={() => setAsking(false)}
          onConfirm={() => onConfirm(owes ? selected : undefined, allowExcess || undefined)}
        />
      ) : (
        <button disabled={pending || (owes ? !selected : !allowExcess)} onClick={() => setAsking(true)}>
          Confirmar: é o pagamento da fatura
        </button>
      )}
    </div>
  );
}
