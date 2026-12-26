// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { todayIso } from '../../../lib/format';
import type { Account, Category, CardSummary } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function account(over: Partial<Account> & Pick<Account, 'id' | 'name'>): Account {
  return {
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    country: 'PT',
    institutionName: null,
    balance: '0.000000',
    status: 'ACTIVE',
    ...over,
  };
}

const accounts: Account[] = [
  account({ id: 'a-bank', name: 'Conta Corrente' }),
  account({ id: 'a-brl', name: 'Conta BR', currency: 'BRL' }),
  account({ id: 'a-meal', name: 'Cartão Refeição', type: 'MEAL_BENEFIT' }),
  account({ id: 'a-old', name: 'Conta Antiga', status: 'ARCHIVED' }),
  account({ id: 'a-loan', name: 'Empréstimo', kind: 'LIABILITY', type: 'LOAN' }),
];

const categories: Category[] = [
  { id: 'exp-main', name: 'Alimentação', type: 'EXPENSE', parentId: null, path: 'Alimentação' },
  { id: 'exp-groc', name: 'Supermercado', type: 'EXPENSE', parentId: 'exp-main', path: 'Alimentação › Supermercado' },
  { id: 'inc-main', name: 'Rendimentos', type: 'INCOME', parentId: null, path: 'Rendimentos' },
  { id: 'inc-sal', name: 'Salário', type: 'INCOME', parentId: 'inc-main', path: 'Rendimentos › Salário' },
];

const cards: CardSummary[] = [
  {
    id: 'card1',
    name: 'Visa Fictícia',
    lastFour: '4242',
    currency: 'EUR',
    holderPersonId: null,
    institutionName: null,
    paymentAccount: null,
    creditLimit: null,
    currentDebt: '0.000000',
    creditBalance: '0.000000',
    accountId: 'card-acc1',
    availableLimit: null,
    closingDay: 5,
    dueDay: 15,
    status: 'ACTIVE',
  },
  {
    id: 'card-old',
    name: 'Visa Antiga',
    lastFour: '0000',
    currency: 'EUR',
    holderPersonId: null,
    institutionName: null,
    paymentAccount: null,
    creditLimit: null,
    currentDebt: '50.000000',
    creditBalance: '0.000000',
    accountId: 'card-acc2',
    availableLimit: null,
    closingDay: 5,
    dueDay: 15,
    status: 'ARCHIVED',
  },
];

const emptyList = { 'GET /finance/transactions?limit=100': { body: { items: [], nextCursor: null } } };
const base = {
  'GET /finance/accounts': { body: accounts },
  'GET /finance/categories/flat': { body: categories },
  'GET /finance/cards': { body: cards },
  ...emptyList,
};

function renderPage() {
  return renderWithClient(<TransactionsPage me={ME} />);
}

async function openForm(label: 'Despesa' | 'Receita' | 'Transferência' | 'Parcelado') {
  await screen.findByText('Sem transações.');
  fireEvent.click(screen.getByRole('button', { name: label }));
}

describe('despesa', () => {
  it('oferece só contas ativas de ativo e cartões ativos como origem', async () => {
    mockApi(base);
    renderPage();
    await openForm('Despesa');

    const source = screen.getByLabelText('Pago com');
    const names = within(source)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual(['Escolher…', 'Conta Corrente', 'Conta BR', 'Cartão Refeição', 'Visa Fictícia (cartão)']);
  });

  it('um cartão como origem envia cardId, não accountId, na moeda do cartão e com a data de hoje', async () => {
    const calls = mockApi({ ...base, 'POST /finance/transactions/expense': { status: 201, body: {} } });
    renderPage();
    await openForm('Despesa');

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Jantar fictício' } });
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '12,5' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'exp-groc' } });
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'card:card1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      cardId: 'card1',
      categoryId: 'exp-groc',
      amount: '12.5',
      currency: 'EUR',
      date: todayIso(),
      description: 'Jantar fictício',
    });
    expect(body).not.toHaveProperty('accountId');
    expect(String(body.idempotencyKey)).toMatch(/^[0-9a-f]{32}$/);
    expect(body).not.toHaveProperty('originalAmount');
    expect(body).not.toHaveProperty('originalCurrency');
  });

  it('a compra em moeda estrangeira só se oferece com um cartão como origem', async () => {
    mockApi(base);
    renderPage();
    await openForm('Despesa');

    expect(screen.queryByLabelText('Valor original')).toBeNull();
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'a-bank' } });
    expect(screen.queryByLabelText('Valor original')).toBeNull();
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'card:card1' } });
    expect(screen.getByLabelText('Valor original')).toBeTruthy();
    expect(screen.getByLabelText('Moeda original')).toBeTruthy();
  });

  it('a compra em moeda estrangeira envia o valor faturado na moeda do cartão e o valor original à parte', async () => {
    const calls = mockApi({ ...base, 'POST /finance/transactions/expense': { status: 201, body: {} } });
    renderPage();
    await openForm('Despesa');

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Compra no Brasil fictícia' } });
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '18,5' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'exp-groc' } });
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'card:card1' } });
    fireEvent.change(screen.getByLabelText('Valor original'), { target: { value: '100,5' } });
    fireEvent.change(screen.getByLabelText('Moeda original'), { target: { value: 'brl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      cardId: 'card1',
      amount: '18.5',
      currency: 'EUR',
      originalAmount: '100.5',
      originalCurrency: 'BRL',
    });
  });

  it('a moeda original escrita em minúsculas segue em maiúsculas e o valor original usa as casas da sua moeda', async () => {
    mockApi(base);
    renderPage();
    await openForm('Despesa');

    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'card:card1' } });
    fireEvent.change(screen.getByLabelText('Moeda original'), { target: { value: 'jpy' } });
    fireEvent.change(screen.getByLabelText('Valor original'), { target: { value: '1,5' } });
    // JPY não tem casas decimais: a vírgula é recusada, nunca arredondada.
    expect(screen.getByLabelText('Valor original').getAttribute('aria-invalid')).toBe('true');
  });

  it('a etiqueta do valor segue a moeda da conta escolhida, nunca a moeda base por omissão', async () => {
    mockApi(base);
    renderPage();
    await openForm('Despesa');

    expect(screen.getByLabelText(/^Valor$/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'a-brl' } });
    expect(screen.getByLabelText('Valor (BRL)')).toBeTruthy();
  });

  it('repetir depois de uma falha de rede usa a mesma chave: a despesa não duplica', async () => {
    let attempts = 0;
    const calls = mockApi({
      ...base,
      'POST /finance/transactions/expense': () => {
        attempts += 1;
        // A primeira tentativa perde a ligação; a segunda chega.
        if (attempts === 1) throw new TypeError('Failed to fetch');
        return { status: 201, body: {} };
      },
    });
    renderPage();
    await openForm('Despesa');

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Café fictício' } });
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '1,20' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'exp-groc' } });
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'a-bank' } });

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Ligação perdida/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Nova despesa' })).toBeNull());

    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(2);
    expect((posts[0]!.body as { idempotencyKey: string }).idempotencyKey).toBe(
      (posts[1]!.body as { idempotencyKey: string }).idempotencyKey,
    );
  });

  it('um 409 deixa o resultado incerto: não se pode gravar outra vez às cegas', async () => {
    mockApi({
      ...base,
      'POST /finance/transactions/expense': { status: 409, body: { type: 'x', title: 'Conflito', status: 409 } },
    });
    renderPage();
    await openForm('Despesa');

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Compra fictícia' } });
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'exp-groc' } });
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'a-bank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText(/O resultado é incerto/)).toBeTruthy();
    const blocked = screen.getByRole<HTMLButtonElement>('button', { name: 'Resultado incerto' });
    expect(blocked.disabled).toBe(true);
  });

  it('uma recusa por categoria mostra a mensagem traduzida para o utilizador', async () => {
    mockApi({
      ...base,
      'POST /finance/transactions/expense': {
        status: 422,
        body: { type: 'x', title: 'Validação', status: 422, detail: 'A categoria pertence a outro tipo de movimento' },
      },
    });
    renderPage();
    await openForm('Despesa');

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Teste' } });
    fireEvent.change(screen.getByLabelText(/Valor/), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'exp-groc' } });
    fireEvent.change(screen.getByLabelText('Pago com'), { target: { value: 'a-bank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText(/A categoria pertence a outro tipo de movimento/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Nova despesa' })).toBeTruthy();
  });
});

describe('receita', () => {
  it('não oferece o cartão alimentação como conta de receita, nem categorias de despesa', async () => {
    mockApi(base);
    renderPage();
    await openForm('Receita');

    const account = within(screen.getByLabelText('Conta'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(account).not.toContain('Cartão Refeição');
    expect(account).toContain('Conta Corrente');

    const category = within(screen.getByLabelText('Categoria'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(category).toEqual(['Escolher…', 'Rendimentos › Salário']);
  });

  it('envia a conta, a categoria e o valor na moeda da conta', async () => {
    const calls = mockApi({ ...base, 'POST /finance/transactions/income': { status: 201, body: {} } });
    renderPage();
    await openForm('Receita');

    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Salário fictício' } });
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '2.000' } });
    // The separators are read as thousands, and the form says so before anything is sent.
    expect(screen.getByText('Lido como 2000 EUR.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'inc-sal' } });
    fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a-brl' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      accountId: 'a-brl',
      categoryId: 'inc-sal',
      amount: '2000',
      currency: 'BRL',
      description: 'Salário fictício',
    });
  });
});

describe('transferência', () => {
  it('a origem não inclui o cartão alimentação; o destino inclui cartões arquivados para pagar dívida', async () => {
    mockApi(base);
    renderPage();
    await openForm('Transferência');

    const from = within(screen.getByLabelText('De'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(from).not.toContain('Cartão Refeição (EUR)');
    expect(from).toContain('Conta Corrente (EUR)');

    const to = within(screen.getByLabelText('Para'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    // Cartões arquivados continuam como destino: a dívida ainda se paga.
    expect(to).toContain('Cartão Visa Antiga (EUR)');
  });

  it('na mesma moeda não pede valor recebido', async () => {
    mockApi(base);
    renderPage();
    await openForm('Transferência');

    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-bank' } });
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'a-meal' } });
    expect(screen.queryByLabelText(/Valor recebido/)).toBeNull();
  });

  it('entre moedas pede o valor recebido e envia-o com a moeda de destino', async () => {
    const calls = mockApi({ ...base, 'POST /finance/transactions/transfer': { status: 201, body: {} } });
    renderPage();
    await openForm('Transferência');

    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-bank' } });
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'a-brl' } });
    fireEvent.change(screen.getByLabelText(/Valor enviado/), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Valor recebido (BRL)'), { target: { value: '550,75' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      fromAccountId: 'a-bank',
      toAccountId: 'a-brl',
      amount: '100',
      currency: 'EUR',
      receivedAmount: '550.75',
      receivedCurrency: 'BRL',
    });
  });

  it('escolher um cartão como destino mostra o pagamento do cartão, não uma transferência', async () => {
    mockApi({ ...base, 'GET /finance/cards/card1/statements': { body: [] } });
    renderPage();
    await openForm('Transferência');

    fireEvent.change(screen.getByLabelText('De'), { target: { value: 'a-bank' } });
    fireEvent.change(screen.getByLabelText('Para'), { target: { value: 'card:card1' } });
    expect(screen.getByText(/Enviar dinheiro para um cartão é pagar o cartão/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Transferência entre contas' })).toBeNull();
  });
});

describe('compra parcelada', () => {
  it('sem cartões, avisa para criar um antes de preencher', async () => {
    mockApi({ ...base, 'GET /finance/cards': { body: [] } });
    renderPage();
    await openForm('Parcelado');

    expect(screen.getByRole('alert').textContent).toMatch(/Crie primeiro um cartão/);
  });

  it('mostra a pré-visualização da prestação e atualiza-a com o número de parcelas', async () => {
    mockApi(base);
    renderPage();
    await openForm('Parcelado');

    fireEvent.change(screen.getByLabelText('Cartão'), { target: { value: 'card1' } });
    fireEvent.change(screen.getByLabelText('Valor total'), { target: { value: '1000' } });
    expect(screen.getByText(/≈ 100,00 por parcela/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Parcelas'), { target: { value: '3' } });
    expect(screen.getByText(/≈ 333,33 por parcela/)).toBeTruthy();
  });

  it('envia a compra uma vez, com a 1.ª fatura só se for indicada', async () => {
    const calls = mockApi({ ...base, 'POST /finance/transactions/installment-purchase': { status: 201, body: {} } });
    renderPage();
    await openForm('Parcelado');

    fireEvent.change(screen.getByLabelText('Cartão'), { target: { value: 'card1' } });
    fireEvent.change(screen.getByLabelText('Valor total'), { target: { value: '600' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'exp-groc' } });
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Televisor fictício' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      cardId: 'card1',
      categoryId: 'exp-groc',
      totalAmount: '600',
      installmentCount: 10,
      currency: 'EUR',
      purchaseDate: todayIso(),
      description: 'Televisor fictício',
    });
    expect(body.firstStatementMonth).toBeUndefined();
  });
});

describe('movement form takes the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Despesa»', async () => {
    mockApi(base);
    renderPage();
    await screen.findByText('Sem transações.');
    const trigger = screen.getByRole('button', { name: 'Despesa' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Nova despesa' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
