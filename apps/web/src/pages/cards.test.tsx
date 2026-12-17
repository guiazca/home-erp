// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CardRefundForm, UnassignedMovements } from './CardTools';
import { ADVANCE, CardLineChoice, RecordedCardPayment, cardSelection, type CardChoice } from './CardLineChoice';
import { CardPaymentForm } from './CardPaymentForm';
import { ME, mockApi, renderWithClient } from '../test-utils';
import type { Account, CardSummary, PreviewRecord, UnassignedMovement } from '../lib/api';
import { todayIso } from '../lib/format';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card = { id: 'c1', accountId: 'a1', name: 'Visa Fictício', currency: 'EUR', status: 'ACTIVE', creditBalance: '0.000000' } as CardSummary;
const line = (over: Partial<PreviewRecord> = {}): PreviewRecord => ({
  id: 'r1', lineNumber: 2, date: '2026-11-10', amount: '20.000000', currency: 'EUR', description: 'PAGAMENTO', externalId: null,
  verdict: 'NEW', duplicateReason: null, duplicateOfId: null, errors: [], suggestedCategoryId: null, suggestedCategoryName: null,
  cardCredit: { suggestion: { kind: 'PAYMENT', reason: 'A descrição fala em pagamento.' }, existingPayment: null },
  ...over,
});

describe('positive card lines (C4-A)', () => {
  it('sends nothing for a line without a choice, even with a suggestion', () => {
    expect(cardSelection(line(), undefined)).toBeNull();
    expect(cardSelection(line(), { kind: '' })).toBeNull();
  });

  it('holds the import while a choice is incomplete', () => {
    expect(cardSelection(line(), { kind: 'REFUND' })).toBe('incomplete');
    expect(cardSelection(line(), { kind: 'PAYMENT', fromAccountId: 'b' })).toBe('incomplete');
    expect(cardSelection(line(), { kind: 'PAYMENT', fromAccountId: 'b', statementId: 's' })).toEqual({ recordId: 'r1', cardLine: 'PAYMENT', paymentFromAccountId: 'b', statementId: 's' });
  });

  it('links a recorded payment instead of creating another', () => {
    const record = line({ cardCredit: { suggestion: null, existingPayment: { transactionId: 't9', daysApart: 1, ambiguous: false } } });
    expect(cardSelection(record, { kind: 'PAYMENT' })).toEqual({ recordId: 'r1', cardLine: 'PAYMENT', linkToTransactionId: 't9' });
  });

  it('starts on «ignore» and shows the suggestion only as text', () => {
    mockApi({});
    const onChange = vi.fn<(next: CardChoice) => void>();
    renderWithClient(<CardLineChoice record={line()} choice={{ kind: '' }} onChange={onChange} cardId="c1" currency="EUR" categories={[]} accounts={[]} locale="pt-PT" />);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'O que é a linha 2' }).value).toBe('');
    expect(screen.getByText(/Sugestão: pagamento/)).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('older movements without a statement (C3-B)', () => {
  const movement = {
    id: 'm1', kind: 'INCOME', date: '2026-10-02', description: 'Crédito antigo', amount: '30.000000', currency: 'EUR',
    preview: { statementClosingDate: '2026-10-20', createsStatement: true, changes: [{ closingDate: '2026-10-20', before: { total: '0.000000', outstanding: '0.000000', creditCarriedForward: '0.000000' }, after: { total: '-30.000000', outstanding: '0.000000', creditCarriedForward: '30.000000' } }] },
  };

  it('shows before and after, and writes only after confirmation', async () => {
    const calls = mockApi({ 'GET /cards/c1/unassigned-movements': { body: { items: [movement], nextCursor: null } }, 'POST /cards/c1/unassigned-movements/m1/assign': { status: 201, body: {} } });
    renderWithClient(<UnassignedMovements card={card} locale="pt-PT" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rever e associar' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('será criada');
    expect(dialog.textContent).toContain('saldo a favor a transitar');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Associar à fatura' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
  });
});

describe('older movements: every page is reachable (DE-12)', () => {
  const one = (id: string, description: string) => ({
    id, kind: 'EXPENSE', date: '2026-10-02', description, amount: '5.000000', currency: 'EUR',
    preview: { statementClosingDate: '2026-10-20', createsStatement: false, changes: [] },
  });

  it('moves to the next page by cursor and back to the first one', async () => {
    const calls = mockApi({
      'GET /cards/c1/unassigned-movements': { body: { items: [one('m1', 'Primeira compra')], nextCursor: 'm1' } },
      'GET /cards/c1/unassigned-movements?cursor=m1': { body: { items: [one('m2', 'Segunda compra')], nextCursor: null } },
    });
    renderWithClient(<UnassignedMovements card={card} locale="pt-PT" />);
    expect(await screen.findByText(/Primeira compra/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    expect(await screen.findByText(/Segunda compra/)).toBeTruthy();
    expect(screen.queryByText(/Primeira compra/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '← Primeira página' }));
    expect(await screen.findByText(/Primeira compra/)).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain('/cards/c1/unassigned-movements?cursor=m1');
  });
});

describe('card refund form (C5-A)', () => {
  it('sends the amount as a string, without a purchase unless one is chosen', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [{ id: 'k1', name: 'Devoluções', type: 'INCOME', parentId: 'p', path: 'Receitas / Devoluções' }] },
      [`GET /transactions?kind=EXPENSE&accountId=a1&limit=50&purchasedTo=${todayIso()}`]: { body: { items: [], nextCursor: null } },
      'POST /transactions/card-refund': { status: 201, body: { linked: '0.000000', unidentified: '12.500000' } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    await screen.findByText('Receitas / Devoluções');
    fireEvent.change(screen.getByLabelText('Valor devolvido (EUR)'), { target: { value: '12,50' } });
    fireEvent.change(screen.getByLabelText('Categoria de receita'), { target: { value: 'k1' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Devolução fictícia' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Registar devolução' }));
    await screen.findByText(/Devolução registada/);
    const sent = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ cardId: 'c1', amount: '12.50', categoryId: 'k1' });
    expect(sent.purchaseTransactionId).toBeUndefined();
    expect(String(sent.idempotencyKey).length).toBeGreaterThanOrEqual(8);
  });
});

describe('paying a card (C9)', () => {
  const bank = { id: 'b1', name: 'Banco Fictício', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' } as Account;
  const statement = (id: string, closingDate: string, outstanding: string) => ({ id, closingDate, outstanding, currency: 'EUR' });
  const submit = () => fireEvent.submit(screen.getByRole('form', { name: 'Pagar o cartão Visa Fictício' }));
  const render = () =>
    renderWithClient(<CardPaymentForm card={card} accounts={[bank]} locale="pt-PT" onDone={() => undefined} />);

  it('proposes the oldest statement owing, accepts a part, and never ticks the excess box', async () => {
    const calls = mockApi({
      // The API lists the newest first.
      'GET /cards/c1/statements': { body: [statement('dec', '2026-12-20', '80.000000'), statement('nov', '2026-11-20', '100.000000')] },
      'POST /transactions/card-payment': { status: 201, body: { id: 'p' } },
    });
    render();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
    expect(screen.getByLabelText<HTMLSelectElement>('Fatura').value).toBe('nov');
    expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(false);
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    fireEvent.change(screen.getByLabelText('Valor (EUR)'), { target: { value: '30,00' } });
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const sent = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ statementId: 'nov', amount: '30.00', fromAccountId: 'b1' });
    expect(sent.allowExcess).toBeUndefined();
    expect(String(sent.idempotencyKey).length).toBeGreaterThanOrEqual(8);
  });

  it('with nothing owed, pays in advance without a statement once confirmed', async () => {
    const calls = mockApi({ 'GET /cards/c1/statements': { body: [] }, 'POST /transactions/card-payment': { status: 201, body: { id: 'p' } } });
    render();
    expect(await screen.findByText('Nada em dívida: pagamento antecipado')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    fireEvent.change(screen.getByLabelText('Valor (EUR)'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('checkbox'));
    submit();
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ allowExcess: true, amount: '50' }));
    expect((calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>).statementId).toBeUndefined();
  });

  /** The bank expense of the same amount that the import recorded first (IMP-008, reverse order). */
  const candidatesUrl = () => `GET /transactions/card-payment-candidates?fromAccountId=b1&amount=100.00&date=${todayIso()}`;
  const bankExpense = [{ id: 'e1', date: '2026-11-24', description: 'Pagamento fatura cartao' }];

  it('alerts about the bank expense before paying, and sends the one the person links', async () => {
    const calls = mockApi({
      'GET /cards/c1/statements': { body: [statement('nov', '2026-11-20', '100.000000')] },
      [candidatesUrl()]: { body: bankExpense },
      'POST /transactions/card-payment': { status: 201, body: { id: 'p' } },
    });
    render();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    expect(await screen.findByText(/Já existe uma despesa de/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Associar a esta despesa' }));
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ linkToTransactionId: 'e1' });
    expect((calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>).separateMovement).toBeUndefined();
  });

  it('a payment that is another movement is sent only after the person says so', async () => {
    const calls = mockApi({
      'GET /cards/c1/statements': { body: [statement('nov', '2026-11-20', '100.000000')] },
      [candidatesUrl()]: { body: bankExpense },
      'POST /transactions/card-payment': { status: 201, body: { id: 'p' } },
    });
    render();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    fireEvent.click(await screen.findByRole('button', { name: 'É outro movimento' }));
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ separateMovement: true });
    expect((calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>).linkToTransactionId).toBeUndefined();
  });

  /** Lets the pending request settle before the screen is read. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const conflict = { status: 409, body: { title: 'Conflito', detail: 'Já existe uma despesa de 100,00 € nesta conta.', code: 'CARD_PAYMENT_BANK_EXPENSE' } };

  it('a refused bank conflict is presented once, with the amount in the card currency and locale', async () => {
    const calls = mockApi({
      'GET /cards/c1/statements': { body: [statement('nov', '2026-11-20', '100.000000')] },
      [candidatesUrl()]: { body: bankExpense },
      'POST /transactions/card-payment': conflict,
    });
    render();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    expect(await screen.findByText(/Já existe uma despesa de/)).toBeTruthy();
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    await settle();
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.textContent).toContain('100,00');
    expect(alerts[0]!.textContent).not.toContain('100.00');
    expect(screen.queryByText('Já existe uma despesa de 100,00 € nesta conta.')).toBeNull();
  });

  it('another 409 is shown as the ordinary error, not as the bank conflict', async () => {
    mockApi({
      'GET /cards/c1/statements': { body: [statement('nov', '2026-11-20', '100.000000')] },
      [candidatesUrl()]: { body: bankExpense },
      'POST /transactions/card-payment': { status: 409, body: { title: 'Conflito', detail: 'O cartão foi alterado entretanto.' } },
    });
    render();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    expect(await screen.findByText(/Já existe uma despesa de/)).toBeTruthy();
    submit();
    expect(await screen.findByText('O cartão foi alterado entretanto.')).toBeTruthy();
    // The ordinary error is shown once; the candidates warning is a different message and stays.
    expect(screen.getAllByText('O cartão foi alterado entretanto.')).toHaveLength(1);
    expect(screen.getByText(/Já existe uma despesa de/)).toBeTruthy();
  });

  it('a refused bank conflict stays visible once a link or a separate movement is chosen', async () => {
    for (const choice of ['Associar a esta despesa', 'É outro movimento']) {
      cleanup();
      mockApi({
        'GET /cards/c1/statements': { body: [statement('nov', '2026-11-20', '100.000000')] },
        [candidatesUrl()]: { body: bankExpense },
        'POST /transactions/card-payment': conflict,
      });
      render();
      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
      fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
      fireEvent.click(await screen.findByRole('button', { name: choice }));
      submit();
      expect(await screen.findByText('Já existe uma despesa de 100,00 € nesta conta.')).toBeTruthy();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
    }
  });

  it('a refused bank conflict with no candidate yet still shows one formatted alert', async () => {
    const calls = mockApi({
      'GET /cards/c1/statements': { body: [statement('nov', '2026-11-20', '100.000000')] },
      [candidatesUrl()]: { body: [] },
      'POST /transactions/card-payment': conflict,
    });
    render();
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Valor (EUR)').value).toBe('100,00'));
    fireEvent.change(screen.getByLabelText('Pagar a partir de'), { target: { value: 'b1' } });
    await settle();
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    submit();
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    await settle();
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.textContent).toContain('100,00');
    expect(alerts[0]!.textContent).not.toContain('100.00');
  });

  it('an imported advance needs the box, and a recorded bank payment is left out by default', () => {
    expect(cardSelection(line(), { kind: 'PAYMENT', fromAccountId: 'b', statementId: ADVANCE })).toBe('incomplete');
    expect(cardSelection(line(), { kind: 'PAYMENT', fromAccountId: 'b', statementId: ADVANCE, allowExcess: true })).toEqual({
      recordId: 'r1', cardLine: 'PAYMENT', paymentFromAccountId: 'b', allowExcess: true,
    });
    const onChange = vi.fn();
    renderWithClient(<RecordedCardPayment line={3} value="" onChange={onChange} />);
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Pagamento de cartão na linha 3' });
    expect([select.value, [...select.options].map((o) => o.value)]).toEqual(['', ['', 'LINK', 'SEPARATE']]);
  });
});

describe('card refund form: the purchase choice is paged and searched (DE-12)', () => {
  const purchase = (id: string, description: string) => ({ id, date: '2026-10-02', description, amount: '9.000000', currency: 'EUR' });
  // The refund date is today by default: the server is asked for the purchases bought by then.
  const base = `/transactions?kind=EXPENSE&accountId=a1&limit=50&purchasedTo=${todayIso()}`;

  it('reaches older purchases with the cursor, and a search starts again from the first page', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [] },
      [`GET ${base}`]: { body: { items: [purchase('p1', 'Compra recente')], nextCursor: 'p1' } },
      [`GET ${base}&cursor=p1`]: { body: { items: [purchase('p2', 'Compra antiga')], nextCursor: null } },
      [`GET ${base}&search=Loja`]: { body: { items: [purchase('p3', 'Loja Ficticia')], nextCursor: null } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    expect(await screen.findByRole('option', { name: /Compra recente/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    expect(await screen.findByRole('option', { name: /Compra antiga/ })).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar compras' }), { target: { value: 'Loja' } });
    expect(await screen.findByRole('option', { name: /Loja Ficticia/ })).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain(`${base}&search=Loja`);
  });

  it('drops a chosen purchase when it leaves the page, so it is never sent unseen', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [{ id: 'k1', name: 'Devoluções', type: 'INCOME', parentId: 'p', path: 'Receitas / Devoluções' }] },
      [`GET ${base}`]: { body: { items: [purchase('p1', 'Compra recente')], nextCursor: 'p1' } },
      [`GET ${base}&cursor=p1`]: { body: { items: [purchase('p2', 'Compra antiga')], nextCursor: null } },
      'POST /transactions/card-refund': { status: 201, body: { linked: '0.000000', unidentified: '3.000000' } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    await screen.findByRole('option', { name: /Compra recente/ });
    fireEvent.change(screen.getByLabelText('Compra devolvida (opcional)'), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    await screen.findByRole('option', { name: /Compra antiga/ });
    fireEvent.change(screen.getByLabelText('Valor devolvido (EUR)'), { target: { value: '3,00' } });
    fireEvent.change(screen.getByLabelText('Categoria de receita'), { target: { value: 'k1' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Devolução fictícia' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Registar devolução' }));
    await screen.findByText(/Devolução registada/);
    const sent = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(sent.purchaseTransactionId).toBeUndefined();
  });

  it('a chosen purchase that a new search hides is not sent, and the choice shows «Não associar»', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [{ id: 'k1', name: 'Devoluções', type: 'INCOME', parentId: 'p', path: 'Receitas / Devoluções' }] },
      [`GET ${base}`]: { body: { items: [purchase('p1', 'Compra recente')], nextCursor: null } },
      [`GET ${base}&search=Loja`]: { body: { items: [purchase('p3', 'Loja Ficticia')], nextCursor: null } },
      'POST /transactions/card-refund': { status: 201, body: { linked: '0.000000', unidentified: '3.000000' } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    await screen.findByRole('option', { name: /Compra recente/ });
    fireEvent.change(screen.getByLabelText('Compra devolvida (opcional)'), { target: { value: 'p1' } });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Pesquisar compras' }), { target: { value: 'Loja' } });
    await screen.findByRole('option', { name: /Loja Ficticia/ });
    // The purchase is no longer among the options the person can see.
    expect(screen.queryByRole('option', { name: /Compra recente/ })).toBeNull();
    expect(screen.getByLabelText<HTMLSelectElement>('Compra devolvida (opcional)').value).toBe('');
    fireEvent.change(screen.getByLabelText('Valor devolvido (EUR)'), { target: { value: '3,00' } });
    fireEvent.change(screen.getByLabelText('Categoria de receita'), { target: { value: 'k1' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Devolução fictícia' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Registar devolução' }));
    await screen.findByText(/Devolução registada/);
    const sent = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(sent.purchaseTransactionId).toBeUndefined();
  });

  it('asks the server again when the refund date changes, and a chosen purchase it no longer offers is not sent', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [{ id: 'k1', name: 'Devoluções', type: 'INCOME', parentId: 'p', path: 'Receitas / Devoluções' }] },
      [`GET ${base}`]: { body: { items: [purchase('p1', 'Compra recente')], nextCursor: null } },
      'GET /transactions?kind=EXPENSE&accountId=a1&limit=50&purchasedTo=2026-10-01': { body: { items: [], nextCursor: null } },
      'POST /transactions/card-refund': { status: 201, body: { linked: '0.000000', unidentified: '3.000000' } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    await screen.findByRole('option', { name: /Compra recente/ });
    fireEvent.change(screen.getByLabelText('Compra devolvida (opcional)'), { target: { value: 'p1' } });
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-10-01' } });
    // A refund dated 2026-10-01 cannot refer to a purchase dated 2026-10-02: the server answers without it.
    await waitFor(() => expect(calls.map((c) => c.path)).toContain('/transactions?kind=EXPENSE&accountId=a1&limit=50&purchasedTo=2026-10-01'));
    await waitFor(() => expect(screen.queryByRole('option', { name: /Compra recente/ })).toBeNull());
    expect(screen.getByLabelText<HTMLSelectElement>('Compra devolvida (opcional)').value).toBe('');
    fireEvent.change(screen.getByLabelText('Valor devolvido (EUR)'), { target: { value: '3,00' } });
    fireEvent.change(screen.getByLabelText('Categoria de receita'), { target: { value: 'k1' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Devolução fictícia' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Registar devolução' }));
    await screen.findByText(/Devolução registada/);
    const sent = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect(sent.date).toBe('2026-10-01');
    expect(sent.purchaseTransactionId).toBeUndefined();
  });

  it('starts the purchase list again from the first page when the refund date changes on a later page', async () => {
    const calls = mockApi({
      'GET /categories/flat': { body: [] },
      [`GET ${base}`]: { body: { items: [purchase('p1', 'Compra recente')], nextCursor: 'p1' } },
      [`GET ${base}&cursor=p1`]: { body: { items: [purchase('p2', 'Compra antiga')], nextCursor: null } },
      'GET /transactions?kind=EXPENSE&accountId=a1&limit=50&purchasedTo=2026-10-01': { body: { items: [purchase('p9', 'Compra de outubro')], nextCursor: null } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    await screen.findByRole('option', { name: /Compra recente/ });
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página →' }));
    await screen.findByRole('option', { name: /Compra antiga/ });
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-10-01' } });
    // The new date is asked for from the first page: the old cursor is never sent with it.
    expect(await screen.findByRole('option', { name: /Compra de outubro/ })).toBeTruthy();
    const withNewDate = calls.map((c) => c.path).filter((path) => path.includes('purchasedTo=2026-10-01'));
    expect(withNewDate.length).toBeGreaterThan(0);
    expect(withNewDate.some((path) => path.includes('cursor='))).toBe(false);
    expect(screen.queryByRole('button', { name: '← Primeira página' })).toBeNull();
  });

  it('shows the purchases the server answers with, without filtering them by date itself', async () => {
    mockApi({
      'GET /categories/flat': { body: [] },
      [`GET ${base}`]: { body: { items: [], nextCursor: null } },
      'GET /transactions?kind=EXPENSE&accountId=a1&limit=50&purchasedTo=2026-10-01': { body: { items: [purchase('p9', 'Compra do servidor')], nextCursor: null } },
    });
    renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-10-01' } });
    // The purchase is dated 2026-10-02, after the refund date: the server decided it is offered, so the form shows it.
    expect(await screen.findByRole('option', { name: /Compra do servidor/ })).toBeTruthy();
  });
});

describe('card screens for a read-only member (issue #152)', () => {
  const readOnly = { ...ME, readOnly: true };

  it('keeps the older movements visible but offers no assign action', async () => {
    const movement = {
      id: 'm1', kind: 'INCOME', date: '2026-10-02', description: 'Crédito antigo', amount: '30.000000', currency: 'EUR',
      preview: { statementClosingDate: '2026-10-20', createsStatement: true, changes: [] },
    } as unknown as UnassignedMovement;
    mockApi({ 'GET /cards/c1/unassigned-movements': { body: { items: [movement], nextCursor: null } } });
    renderWithClient(<UnassignedMovements card={card} locale="pt-PT" />, readOnly);

    expect(await screen.findByText(/Crédito antigo/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rever e associar' })).toBeNull();
  });

  it('gives no refund form and no payment form to a read-only member', () => {
    mockApi({ 'GET /cards/c1/statements': { body: [] } });
    const refund = renderWithClient(<CardRefundForm card={card} locale="pt-PT" onClose={() => undefined} />, readOnly);
    expect(refund.container.textContent).toBe('');
    refund.unmount();

    const payment = renderWithClient(<CardPaymentForm card={card} accounts={[]} locale="pt-PT" onDone={() => undefined} />, readOnly);
    expect(payment.container.textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Confirmar pagamento' })).toBeNull();
  });
});
