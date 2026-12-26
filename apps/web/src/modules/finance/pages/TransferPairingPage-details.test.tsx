// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { TransferPairingPage } from './TransferPairingPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dados sintéticos: contas, cartões e valores inventados.
const side = (transactionId: string, accountName: string, amount: string) => ({
  transactionId,
  description: `Transferência ${accountName}`,
  date: '2026-11-20',
  accountName,
  amount,
  currency: 'EUR',
});

const pair = (overrides: Record<string, unknown> = {}) => ({
  debit: side('t-debit', 'Conta A', '-100.00'),
  credit: side('t-credit', 'Conta B', '100.00'),
  crossCurrency: false,
  ambiguous: false,
  ...overrides,
});

const body = (candidates: unknown[], extra: Record<string, unknown> = {}) => ({
  period: { from: '2026-11-01', to: '2026-11-30' },
  truncated: false,
  limit: 2000,
  boundaryPairs: 0,
  crossCurrencyNote: 'nota fictícia',
  candidates,
  ...extra,
});

type Route = { status?: number; body: unknown };
const open = (candidates: unknown[], extra: Record<string, unknown> = {}, routes: Record<string, Route> = {}) => {
  const calls = mockApi({ 'GET /finance/transfers/candidates': { body: body(candidates, extra) }, ...routes });
  renderWithClient(<TransferPairingPage me={ME} />);
  return calls;
};

const posts = (calls: FetchCall[]) => calls.filter((c) => c.method === 'POST' && c.path === '/finance/transfers/pair');

describe('TransferPairingPage: what a candidate says about itself', () => {
  it('shows the implied rate of a cross-currency pair without trailing zeros', async () => {
    open([pair({ crossCurrency: true, impliedRate: '0.170000000' })]);

    expect(await screen.findByText(/Câmbio · taxa efetiva 0,17/)).toBeTruthy();
  });

  it('keeps every digit of a whole-number implied rate', async () => {
    open([pair({ crossCurrency: true, impliedRate: '100.000000000000' })]);

    expect(await screen.findByText(/Câmbio · taxa efetiva 100$/)).toBeTruthy();
  });

  it('flags a pair that has more than one possible match as ambiguous', async () => {
    open([pair({ ambiguous: true })]);

    expect(await screen.findByText('Ambíguo: há mais do que um par possível')).toBeTruthy();
  });

  it('says how many pairs cross the period boundary when nothing is inside it', async () => {
    open([], { boundaryPairs: 2 });

    expect(await screen.findByText(/2 par\(es\) liga\(m\) este período/)).toBeTruthy();
    expect(screen.getByText('Não há transferências por emparelhar neste período.')).toBeTruthy();
  });
});

describe('TransferPairingPage: a refused pairing', () => {
  it('shows the server detail and sends nothing more', async () => {
    const calls = open(
      [pair()],
      {},
      {
        'POST /finance/transfers/pair': { status: 409, body: { title: 'Conflito', status: 409, detail: 'Já emparelhado fictício.' } },
      },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    expect(await screen.findByText('Já emparelhado fictício.')).toBeTruthy();
    expect(posts(calls)).toHaveLength(1);
  });

  it('falls back to the title when the refusal has no detail', async () => {
    open(
      [pair()],
      {},
      {
        'POST /finance/transfers/pair': { status: 422, body: { title: 'Par inválido fictício', status: 422 } },
      },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    expect(await screen.findByText('Par inválido fictício')).toBeTruthy();
  });

  it('says the server could not be reached when the request never gets there', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: { method?: string }) => {
        if (init?.method === 'POST') return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(new Response(JSON.stringify(body([pair()])), { status: 200 }));
      }),
    );
    renderWithClient(<TransferPairingPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar: é uma transferência' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    await waitFor(() => expect(screen.getByText('Não foi possível contactar o servidor.')).toBeTruthy());
  });
});

describe('TransferPairingPage: money arriving on a card pays a statement', () => {
  const cardPair = pair({
    cardPayment: {
      cardName: 'Cartão Ficticio',
      suggestedStatementId: 's2',
      statements: [
        { id: 's1', closingDate: '2026-10-05', outstanding: '100.00' },
        { id: 's2', closingDate: '2026-11-05', outstanding: '250.00' },
      ],
    },
  });

  it('pre-selects the suggested statement and sends the one the person picks', async () => {
    const calls = open([cardPair], {}, { 'POST /finance/transfers/pair': { body: {} } });

    const select = await screen.findByLabelText<HTMLSelectElement>('Fatura paga (Cartão Ficticio)');
    expect(select.value).toBe('s2');
    fireEvent.change(select, { target: { value: 's1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar: é o pagamento da fatura' }));
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]!.body).toEqual({ debitTransactionId: 't-debit', creditTransactionId: 't-credit', statementId: 's1' });
  });

  it('asks before paying, and does not pay until the person confirms', async () => {
    const calls = open([cardPair], {}, { 'POST /finance/transfers/pair': { body: {} } });
    await screen.findByLabelText('Fatura paga (Cartão Ficticio)');

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar: é o pagamento da fatura' }));

    expect(screen.getByText(/as duas transações originais ficam canceladas/i)).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
  });

  it('with no statement owed, needs the excess to be accepted before it can be confirmed', async () => {
    const calls = open(
      [
        pair({
          cardPayment: { cardName: 'Cartão Ficticio', suggestedStatementId: null, statements: [] },
        }),
      ],
      {},
      { 'POST /finance/transfers/pair': { body: {} } },
    );

    expect(
      await screen.findByText(
        'O cartão Cartão Ficticio não tem faturas em dívida. Se este dinheiro é um pagamento antecipado, confirme-o abaixo; se é uma devolução, deixe os dois movimentos como estão.',
      ),
    ).toBeTruthy();
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Confirmar: é o pagamento da fatura' });
    expect(confirm.disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Aceito que o que a fatura não pedir fique como saldo a favor' }));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    fireEvent.click(screen.getByRole('button', { name: 'Emparelhar' }));

    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]!.body).toEqual({ debitTransactionId: 't-debit', creditTransactionId: 't-credit', allowExcess: true });
  });
});
