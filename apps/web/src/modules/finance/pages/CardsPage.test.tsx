// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CardsPage } from './CardsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Account, CardSummary } from '../../../lib/api';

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
  account({ id: 'acc-bank', name: 'Conta Corrente' }),
  account({ id: 'acc-meal', name: 'Cartão Refeição', type: 'MEAL_BENEFIT' }),
];

function card(over: Partial<CardSummary> & Pick<CardSummary, 'id' | 'name'>): CardSummary {
  return {
    lastFour: '4242',
    currency: 'EUR',
    holderPersonId: null,
    institutionName: null,
    paymentAccount: { id: 'acc-bank', name: 'Conta Corrente' },
    creditLimit: null,
    currentDebt: '0.000000',
    creditBalance: '0.000000',
    accountId: 'card-acc',
    availableLimit: null,
    closingDay: 25,
    dueDay: 8,
    status: 'ACTIVE',
    ...over,
  };
}

const people = [{ id: 'p1', displayName: 'Pessoa Fictícia', relationship: null, isActive: true, hasLogin: false, isMe: true, role: null }];

function routes(cards: CardSummary[], extra: Record<string, unknown> = {}) {
  return {
    'GET /finance/cards': { body: cards },
    'GET /finance/accounts': { body: accounts },
    'GET /people': { body: people },
    ...extra,
  };
}

function renderPage() {
  return renderWithClient(<CardsPage me={ME} />);
}

describe('lista de cartões', () => {
  it('sem cartões, convida a criar um', async () => {
    mockApi(routes([]));
    renderPage();

    expect(await screen.findByText('Ainda não há cartões.')).toBeTruthy();
  });

  it('uma falha ao carregar os cartões não aparece como lista vazia', async () => {
    mockApi({
      'GET /finance/cards': { status: 500, body: { type: 'x', title: 'Erro no servidor', status: 500 } },
      'GET /finance/accounts': { body: [] },
      'GET /people': { body: [] },
    });
    renderPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Ainda não há cartões.')).toBeNull();
  });

  it('mostra dívida, saldo a favor e limite e disponível só quando há limite', async () => {
    mockApi(
      routes([
        card({
          id: 'c1',
          name: 'Visa Fictícia',
          currentDebt: '320.000000',
          creditBalance: '15.000000',
          creditLimit: '2000.000000',
          availableLimit: '1680.000000',
        }),
        card({ id: 'c2', name: 'Mastercard Fictícia' }),
      ]),
    );
    renderPage();

    const visa = (await screen.findByRole('heading', { name: /Visa Fictícia/ })).closest('section') as HTMLElement;
    expect(within(visa).getByText('Dívida total')).toBeTruthy();
    expect(within(visa).getByText('Saldo a favor')).toBeTruthy();
    expect(within(visa).getByText('Disponível')).toBeTruthy();
    expect(within(visa).getByText(/1\D?680,00/)).toBeTruthy();

    const master = screen.getByRole('heading', { name: /Mastercard Fictícia/ }).closest('section') as HTMLElement;
    expect(within(master).queryByText('Limite')).toBeNull();
    expect(within(master).queryByText('Saldo a favor')).toBeNull();
  });

  it('cartão arquivado concorda com o género e perde «Registar devolução», mas mantém «Pagar cartão»', async () => {
    mockApi(routes([card({ id: 'c1', name: 'Visa Antiga', status: 'ARCHIVED' })]));
    renderPage();

    const section = (await screen.findByRole('heading', { name: /Visa Antiga/ })).closest('section') as HTMLElement;
    expect(within(section).getByText('Arquivado')).toBeTruthy();
    expect(within(section).queryByRole('button', { name: 'Registar devolução' })).toBeNull();
    expect(within(section).getByRole('button', { name: 'Pagar cartão' })).toBeTruthy();
    expect(within(section).getByRole('button', { name: 'Reativar' })).toBeTruthy();
  });
});

describe('criar cartão', () => {
  it('a moeda por omissão é a do agregado, e fica sempre em maiúsculas', async () => {
    mockApi(routes([]));
    renderPage();

    await screen.findByText('Ainda não há cartões.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo cartão' }));
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Moeda').value).toBe('EUR');

    fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'brl' } });
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Moeda').value).toBe('BRL');
  });

  it('envia o cartão com dias e limite decimais, sem limite nem conta quando não foram escolhidos', async () => {
    const calls = mockApi(routes([], { 'POST /finance/cards': { status: 201, body: {} } }));
    renderPage();

    await screen.findByText('Ainda não há cartões.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo cartão' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Visa Nova' } });
    fireEvent.change(screen.getByLabelText('Dia de fecho'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Dia de vencimento'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar cartão' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const body = calls.find((c) => c.method === 'POST')?.body as Record<string, unknown>;
    expect(body).toEqual({
      name: 'Visa Nova',
      currency: 'EUR',
      closingDay: 5,
      dueDay: 15,
      holderPersonId: undefined,
      paymentAccountId: undefined,
      creditLimit: undefined,
    });
    expect(JSON.stringify(body)).not.toContain('creditLimit');
  });

  it('com limite, conta de pagamento e titular escolhidos, envia-os; a conta de cartão alimentação não é oferecida', async () => {
    const calls = mockApi(routes([], { 'POST /finance/cards': { status: 201, body: {} } }));
    renderPage();

    await screen.findByText('Ainda não há cartões.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo cartão' }));
    const payAccount = within(screen.getByLabelText('Conta de pagamento'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(payAccount).toEqual(['Nenhuma', 'Conta Corrente']);

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Visa Nova' } });
    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '1.500,50' } });
    fireEvent.change(screen.getByLabelText('Conta de pagamento'), { target: { value: 'acc-bank' } });
    await screen.findByRole('option', { name: 'Pessoa Fictícia' });
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar cartão' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      creditLimit: '1500.50',
      paymentAccountId: 'acc-bank',
      holderPersonId: 'p1',
    });
  });

  it('uma recusa da API aparece e o formulário fica aberto para corrigir', async () => {
    mockApi(
      routes([], {
        'POST /finance/cards': {
          status: 422,
          body: { type: 'x', title: 'Validação', status: 422, detail: 'O dia de fecho tem de estar entre 1 e 31' },
        },
      }),
    );
    renderPage();

    await screen.findByText('Ainda não há cartões.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo cartão' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Visa Nova' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar cartão' }));

    expect(await screen.findByText('O dia de fecho tem de estar entre 1 e 31')).toBeTruthy();
    expect(screen.getByLabelText('Nome')).toBeTruthy();
  });

  it('uma recusa com código mostra o texto do catálogo, não o detail do servidor', async () => {
    mockApi(
      routes([], {
        'POST /finance/cards': {
          status: 403,
          body: { type: 'x', title: 'Proibido', status: 403, detail: 'Texto em bruto do servidor', messageCode: 'AUTH_ACCESS_READ_ONLY' },
        },
      }),
    );
    renderPage();

    await screen.findByText('Ainda não há cartões.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo cartão' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Visa Nova' } });
    fireEvent.click(screen.getByRole('button', { name: 'Criar cartão' }));

    expect(await screen.findByText('O seu acesso é só de leitura.')).toBeTruthy();
    expect(screen.queryByText('Texto em bruto do servidor')).toBeNull();
  });
});

describe('editar cartão', () => {
  it('limpar o limite e a conta envia null; o titular só vai no pedido se mudar', async () => {
    const calls = mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia', creditLimit: '1000.000000' })], { 'PATCH /finance/cards/c1': { body: {} } }),
    );
    renderPage();

    await screen.findByRole('heading', { name: /Visa Fictícia/ });
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Limite').value).toBe('1000,00');

    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Conta de pagamento'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      name: 'Visa Fictícia',
      creditLimit: null,
      paymentAccountId: null,
    });
  });

  it('a conta de pagamento arquivada continua visível e escolhível, com a indicação', async () => {
    mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia', paymentAccount: { id: 'acc-old', name: 'Conta Antiga' } })], {
        'PATCH /finance/cards/c1': { body: {} },
      }),
    );
    renderPage();

    await screen.findByRole('heading', { name: /Visa Fictícia/ });
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByRole('option', { name: 'Conta Antiga (arquivada)' })).toBeTruthy();
  });

  it('mudar o titular envia-o', async () => {
    const calls = mockApi(routes([card({ id: 'c1', name: 'Visa Fictícia' })], { 'PATCH /finance/cards/c1': { body: {} } }));
    renderPage();

    await screen.findByRole('heading', { name: /Visa Fictícia/ });
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    await screen.findByRole('option', { name: 'Pessoa Fictícia' });
    fireEvent.change(screen.getByLabelText('Titular'), { target: { value: 'p1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ holderPersonId: 'p1' });
  });

  it('o formulário não mostra a moeda nem os dias como campos editáveis', async () => {
    mockApi(routes([card({ id: 'c1', name: 'Visa Fictícia' })]));
    renderPage();

    await screen.findByRole('heading', { name: /Visa Fictícia/ });
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByText(/Moeda e dias de fecho\/vencimento não se alteram/)).toBeTruthy();
    expect(screen.queryByLabelText('Dia de fecho')).toBeNull();
  });
});

describe('arquivar e reativar', () => {
  it('arquivar pede confirmação e explica que a dívida continua a poder ser paga', async () => {
    const calls = mockApi(routes([card({ id: 'c1', name: 'Visa Fictícia' })], { 'POST /finance/cards/c1/archive': { body: {} } }));
    renderPage();

    await screen.findByRole('heading', { name: /Visa Fictícia/ });
    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }));
    expect(screen.getByText(/a dívida em aberto continua a poder ser paga/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Arquivar' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Arquivar' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/cards/c1/archive')).toBe(true));
  });

  it('reativar explica que o cartão volta a aceitar compras', async () => {
    const calls = mockApi(
      routes([card({ id: 'c1', name: 'Visa Antiga', status: 'ARCHIVED' })], { 'POST /finance/cards/c1/reactivate': { body: {} } }),
    );
    renderPage();

    await screen.findByRole('heading', { name: /Visa Antiga/ });
    fireEvent.click(screen.getByRole('button', { name: 'Reativar' }));
    expect(screen.getByText('Volta a aceitar compras.')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/cards/c1/reactivate')).toBe(true));
  });
});

describe('faturas', () => {
  const statement = {
    id: 's1',
    periodStart: '2026-10-26',
    periodEnd: '2026-11-25',
    closingDate: '2026-11-25',
    dueDate: '2026-12-08',
    totalAmount: '300.000000',
    paidAmount: '100.000000',
    creditBroughtForward: '0.000000',
    creditApplied: '20.000000',
    creditCarriedForward: '0.000000',
    outstanding: '200.000000',
    currency: 'EUR',
    status: 'PARTIALLY_PAID',
  };

  it('lista a fatura com o estado, o saldo usado e o que está em aberto, e oferece pagar', async () => {
    mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia' })], {
        'GET /finance/cards/c1/statements': { body: [statement] },
        'GET /finance/cards/c1/unassigned-movements': { body: { items: [], nextCursor: null } },
      }),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ver faturas' }));
    expect(await screen.findByText('Parcialmente paga')).toBeTruthy();
    expect(screen.getByText(/Saldo a favor usado:/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pagar' })).toBeTruthy();
  });

  it('uma fatura já paga não oferece «Pagar»; o saldo a transitar aparece', async () => {
    mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia' })], {
        'GET /finance/cards/c1/statements': {
          body: [{ ...statement, status: 'PAID', outstanding: '0.000000', paidAmount: '300.000000', creditCarriedForward: '40.000000' }],
        },
        'GET /finance/cards/c1/unassigned-movements': { body: { items: [], nextCursor: null } },
      }),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ver faturas' }));
    expect(await screen.findByText('Paga')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pagar' })).toBeNull();
    expect(screen.getByText(/A favor, a transitar:/)).toBeTruthy();
  });

  it('sem faturas, diz como começar', async () => {
    mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia' })], {
        'GET /finance/cards/c1/statements': { body: [] },
        'GET /finance/cards/c1/unassigned-movements': { body: { items: [], nextCursor: null } },
      }),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ver faturas' }));
    expect(await screen.findByText('Sem faturas. Registe uma compra neste cartão.')).toBeTruthy();
  });

  it('uma falha ao carregar as faturas aparece como erro, não como ausência de faturas', async () => {
    mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia' })], {
        'GET /finance/cards/c1/statements': { status: 500, body: { type: 'x', title: 'Erro no servidor', status: 500 } },
        'GET /finance/cards/c1/unassigned-movements': { body: { items: [], nextCursor: null } },
      }),
    );
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Ver faturas' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Sem faturas. Registe uma compra neste cartão.')).toBeNull();
  });

  it('«Pagar cartão» abre o pagamento e fecha-o ao premir de novo', async () => {
    mockApi(
      routes([card({ id: 'c1', name: 'Visa Fictícia' })], {
        'GET /finance/cards/c1/statements': { body: [] },
        'GET /finance/transactions/card-payment-candidates': { body: [] },
      }),
    );
    renderPage();

    const toggle = await screen.findByRole('button', { name: 'Pagar cartão' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
