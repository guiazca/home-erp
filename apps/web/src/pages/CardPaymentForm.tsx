import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type CardSummary, type Statement } from '../lib/api';
import { FormCard, MoneyField, SelectField, StaleDataAlert, TextField, useIsDirty } from '../ui';
import { formatDate, formatMoney, signOf, todayIso } from '../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../lib/amount';

/** A bank expense that may already hold this debit: the person decides, the server never guesses. */
type BankChoice = { kind: 'link'; id: string } | { kind: 'separate' } | null;

type BankCandidate = { id: string; date: string; description: string };

/** The amount as the server reads it, or null while the field is not yet a valid amount. */
function readApiAmount(text: string, currency: string, prefilled?: string): string | null {
  try {
    return toApiDecimal(text, amountRule(currency), prefilled);
  } catch {
    return null;
  }
}

const newKey = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
/** "13.000000" → "13.00", without turning the amount into a number. */

/**
 * The one way to pay a card, also where a transfer to it was meant (C9):
 * in full, in part, in advance or above what is owed. The server decides what
 * is allowed; going above needs the box to be ticked.
 */
export function CardPaymentForm({
  card,
  accounts,
  locale,
  initialStatementId,
  initialFromAccountId,
  onDone,
  onCancel,
}: {
  card: CardSummary;
  accounts: Account[];
  locale: string;
  initialStatementId?: string;
  initialFromAccountId?: string;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const queryClient = useQueryClient();
  // One key per opened form: sending it twice pays once.
  const [idempotencyKey] = useState(newKey);
  const [fromAccountId, setFrom] = useState(initialFromAccountId ?? '');
  // null = not chosen by the person: the oldest statement owing, and its whole amount.
  const [statementChoice, setStatement] = useState<string | null>(initialStatementId ?? null);
  const [typed, setTyped] = useState<string | null>(null);
  const [allowExcess, setAllowExcess] = useState(false);
  const [date, setDate] = useState(todayIso());
  const [bankChoice, setBankChoice] = useState<BankChoice>(null);

  const statements = useQuery<Statement[]>({
    queryKey: ['statements', card.id],
    queryFn: () => api.get<Statement[]>(`/cards/${card.id}/statements`),
  });
  // Oldest first. The list is only offered; the amounts come from the server.
  const owing = (statements.data ?? []).filter((s) => signOf(s.outstanding) > 0).reverse();
  const statementId = statementChoice ?? owing[0]?.id ?? '';
  const selected = owing.find((s) => s.id === statementId);
  const prefilled = selected ? amountFieldText(selected.outstanding, card.currency) : undefined;
  const amount = typed ?? prefilled ?? '';
  const sources = accounts.filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT' && a.currency === card.currency);
  const apiAmount = readApiAmount(amount, card.currency, prefilled);

  // Bank expenses of the source account that may already hold this debit (imported first).
  const candidates = useQuery<BankCandidate[]>({
    queryKey: ['card-payment-candidates', fromAccountId, apiAmount, date],
    enabled: Boolean(fromAccountId && apiAmount && date),
    queryFn: () =>
      api.get<BankCandidate[]>(
        `/transactions/card-payment-candidates?fromAccountId=${fromAccountId}&amount=${apiAmount}&date=${date}`,
      ),
  });
  const pay = useMutation({
    mutationFn: () =>
      api.post('/transactions/card-payment', {
        cardId: card.id,
        fromAccountId,
        amount: toApiDecimal(amount, amountRule(card.currency), prefilled),
        date,
        statementId: statementId || undefined,
        allowExcess: allowExcess || undefined,
        linkToTransactionId: bankChoice?.kind === 'link' ? bankChoice.id : undefined,
        separateMovement: bankChoice?.kind === 'separate' || undefined,
        idempotencyKey,
      }),
    onSuccess: () => {
      for (const key of ['statements', 'cards', 'accounts', 'dashboard', 'transactions', 'calendar', 'report-balances']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      onDone();
    },
  });

  // A choice belongs to the amount, account and date it was made for; so does a refusal.
  const resetPay = pay.reset;
  useEffect(() => {
    setBankChoice(null);
    resetPay();
  }, [fromAccountId, apiAmount, date, resetPay]);

  // Only the FIN-016 refusal (identified by its code, not by the status alone) is
  // presented by the warning below. Any other 409 keeps its ordinary error message.
  const bankConflict = pay.error instanceof ApiError && pay.error.status === 409 && pay.error.problem.code === 'CARD_PAYMENT_BANK_EXPENSE';
  // The warning is shown only while no choice is made; once one is, a refusal is the form error.
  const bankAlert = bankChoice === null && apiAmount !== null && (bankConflict || (candidates.data ?? []).length > 0);
  const formError = bankConflict && bankAlert ? undefined : (pay.error ?? statements.error);

  const dirty = useIsDirty([fromAccountId, statementChoice, typed, allowExcess, date, bankChoice]);
  return (
    <FormCard dirty={dirty}
      title={`Pagar o cartão ${card.name}`}
      hint="O pagamento abate a dívida e a fatura. Não é uma nova despesa: a despesa aconteceu na compra."
      submitLabel="Confirmar pagamento"
      pending={pay.isPending}
      error={formError}
      onSubmit={() => pay.mutate()}
      onCancel={onCancel}
    >
      <div className="form-row">
        <SelectField label="Pagar a partir de" value={fromAccountId} onChange={setFrom} required>
          <option value="">Escolher…</option>
          {sources.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Fatura"
          value={statementId}
          onChange={(id) => {
            setStatement(id);
            setTyped(null);
          }}
        >
          {owing.map((s) => (
            <option key={s.id} value={s.id}>
              Fecho {formatDate(s.closingDate, locale)} · em aberto {formatMoney(s.outstanding, s.currency, locale)}
            </option>
          ))}
          {/* "Nothing is owed" is only true once the server has answered. */}
          {owing.length === 0 && (
            <option value="">
              {statements.data
                ? 'Nada em dívida: pagamento antecipado'
                : statements.isError
                  ? 'Faturas por carregar'
                  : 'A carregar faturas…'}
            </option>
          )}
        </SelectField>
        <MoneyField label={`Valor (${card.currency})`} hint="Pode pagar só uma parte." currency={card.currency} prefilled={prefilled} value={amount} onChange={setTyped} required />
        <TextField label="Data do pagamento" type="date" value={date} onChange={setDate} required />
      </div>
      <label className="row small">
        <input type="checkbox" style={{ width: 'auto' }} checked={allowExcess} onChange={(e) => setAllowExcess(e.target.checked)} />
        Aceito pagar a mais ou antecipadamente: o que a fatura não pedir fica como saldo a favor
      </label>
      {bankAlert && (
        <div className="alert alert--warning" role="alert">
          <p>
            Já existe uma despesa de {formatMoney(apiAmount, card.currency, locale)} nesta conta, em datas próximas.
            {(candidates.data ?? []).length > 0
              ? ' Se é a saída deste pagamento, associe-a: fica cancelada e o pagamento passa a ser o único movimento. Não é automático.'
              : ' Confirme se é outro movimento; o pagamento não associa nada automaticamente.'}
          </p>
          {candidates.data && candidates.isError && <StaleDataAlert />}
          {(candidates.data ?? []).map((c) => (
            <div key={c.id} className="row small">
              <span>
                {formatDate(c.date, locale)} · {c.description}
              </span>
              <button type="button" onClick={() => setBankChoice({ kind: 'link', id: c.id })}>
                Associar a esta despesa
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setBankChoice({ kind: 'separate' })}>
            É outro movimento
          </button>
        </div>
      )}
      {bankChoice !== null && (
        <p className="small" role="status">
          {bankChoice.kind === 'link'
            ? 'A despesa escolhida será cancelada e substituída por este pagamento.'
            : 'Será registado como um movimento distinto da despesa da conta.'}{' '}
          <button type="button" onClick={() => setBankChoice(null)}>
            Alterar
          </button>
        </p>
      )}
    </FormCard>
  );
}
