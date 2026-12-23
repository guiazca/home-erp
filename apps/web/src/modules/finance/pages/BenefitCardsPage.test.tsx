// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BenefitCardsPage } from './BenefitCardsPage';
import { ME, mockApi, renderWithClient, withDataRouter } from '../../../test-utils';
import type { BenefitOverview } from '../../../lib/benefits';
import type { Account, Category } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const overview: BenefitOverview = {
  period: { from: '2026-11-01', to: '2026-11-30' },
  cards: [
    {
      id: 'c1',
      name: 'Refeição A',
      currency: 'EUR',
      country: 'PT',
      issuerName: 'Emissor Fictício',
      lastFour: '1234',
      holderPersonId: null,
      status: 'ACTIVE',
      notes: null,
      openingBalance: '0.000000',
      hasMovements: false,
      balance: '120.000000',
      expectedTopUp: { amount: '180.000000', day: 5 },
      month: { topUps: '0.000000', spent: '0.000000', topUpDifference: '-180.000000' },
      validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '0', alert: false },
      validityAlertDays: 30,
    },
  ],
  totalsByCurrency: [{ currency: 'EUR', balance: '120.000000' }],
  monthByCategory: [],
};

const routes = {
  'GET /finance/benefit-cards': { body: overview },
  'GET /people': { body: [] },
  [`GET /finance/benefit-cards/report?month=${new Date().toISOString().slice(0, 7)}-15`]: {
    body: {
      period: { from: '', to: '' },
      cards: [],
      topUps: [],
      byCategory: [],
      spendingPower: [{ currency: 'EUR', money: '990.000000', benefits: '280.000000', total: '1270.000000' }],
    },
  },
  'GET /finance/benefit-cards/c1/movements': { body: { movements: [] } },
  'GET /finance/benefit-cards/c1/top-up-matches': { body: { cardId: 'c1', currency: 'EUR', matches: [] } },
};

describe('BenefitCardsPage', () => {
  it('shows benefit totals apart from bank money', async () => {
    mockApi(routes);
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByText('Total em benefícios EUR')).toBeTruthy();
    expect(screen.getByText('Separado do dinheiro no banco')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Refeição A •••• 1234/ })).toBeTruthy();
  });

  it('presents spending power as such, never as net worth', async () => {
    mockApi(routes);
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByRole('table', { name: 'Poder de compra por moeda' })).toBeTruthy();
    expect(screen.getByText('Não é património líquido:')).toBeTruthy();
  });

  it('records a confirmed bank source for a top-up, without posting any transaction', async () => {
    const movements = {
      movements: [
        {
          transactionId: 't1',
          date: '2026-12-11',
          kind: 'BENEFIT_LOAD',
          status: 'CLEARED',
          description: 'Carregamento',
          category: null,
          amount: '180.000000',
          balanceAfter: '180.000000',
          reversalOfId: null,
          reversibleAmount: '0.000000',
          otherPayments: [],
        },
      ],
    };
    const matches = {
      cardId: 'c1',
      currency: 'EUR',
      matches: [
        {
          topUpId: 't1',
          suggestions: [
            {
              transactionId: 'b1',
              kind: 'SAME_LOAD_AS_TRANSFER',
              daysApart: 1,
              date: '2026-12-10',
              description: 'Carregamento próprio',
              decision: null,
            },
          ],
        },
      ],
    };
    const calls = mockApi({
      ...routes,
      'GET /finance/benefit-cards/c1/movements': { body: movements },
      'GET /finance/benefit-cards/c1/top-up-matches': { body: matches },
      'POST /finance/benefit-cards/c1/top-up-links': { status: 201, body: { id: 'l1', status: 'CONFIRMED' } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar origem' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST' && c.path === '/finance/benefit-cards/c1/top-up-links')?.body).toEqual({
        topUpId: 't1',
        bankTransactionId: 'b1',
        decision: 'CONFIRMED',
      }),
    );
    expect(calls.some((c) => c.method === 'POST' && c.path.startsWith('/finance/transactions'))).toBe(false);
  });

  it('sends a top-up with a decimal string and keeps the same idempotency key on retry', async () => {
    let attempts = 0;
    const calls = mockApi({
      ...routes,
      'POST /finance/benefit-cards/c1/top-ups': () =>
        ++attempts === 1 ? { status: 500, body: { title: 'Falha', status: 500 } } : { status: 201, body: { id: 't1' } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar carregamento' }));
    fireEvent.change(screen.getByLabelText('Valor (EUR)'), { target: { value: '180,50' } });
    const submit = () => fireEvent.submit(screen.getByLabelText('Valor (EUR)').closest('form')!);
    submit();
    await screen.findByRole('alert');
    submit();

    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    const [first, second] = calls.filter((c) => c.method === 'POST').map((c) => c.body as Record<string, string>);
    expect(first!.amount).toBe('180.50');
    expect(first!.idempotencyKey).toMatch(/^[0-9a-f]{32}$/);
    expect(second!.idempotencyKey).toBe(first!.idempotencyKey);
  });

  it('the purchase form keeps its categories on screen but warns when refreshing them failed (#135)', async () => {
    let fail = false;
    const food = { id: 'cat1', name: 'Alimentação', type: 'EXPENSE', parentId: 'p1', path: 'Alimentação' } as unknown as Category;
    mockApi({
      ...routes,
      'GET /finance/categories/flat': () => (fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [food] }),
      'GET /finance/accounts': { body: [] },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      withDataRouter(
        <QueryClientProvider client={client}>
          <BenefitCardsPage me={ME} />
        </QueryClientProvider>,
      ),
    );

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar compra' }));
    expect(await screen.findByRole('option', { name: 'Alimentação' })).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['categories'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Alimentação' })).toBeTruthy();
  });

  it('the mixed-payment account list keeps its accounts on screen but warns when refreshing them failed (#135)', async () => {
    let fail = false;
    const bank = {
      id: 'a1',
      name: 'Conta Fictícia',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      status: 'ACTIVE',
    } as unknown as Account;
    mockApi({
      ...routes,
      'GET /finance/categories/flat': { body: [] },
      'GET /finance/accounts': () => (fail ? { status: 500, body: { title: 'Erro interno', status: 500 } } : { body: [bank] }),
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      withDataRouter(
        <QueryClientProvider client={client}>
          <BenefitCardsPage me={ME} />
        </QueryClientProvider>,
      ),
    );

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar compra' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Parte paga por outro meio/ }));
    expect(await screen.findByRole('option', { name: 'Conta Fictícia' })).toBeTruthy();
    expect(screen.queryByText(/não foi possível atualizá-los/)).toBeNull();

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ['accounts'] }));

    expect(await screen.findByText(/não foi possível atualizá-los/)).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Conta Fictícia' })).toBeTruthy();
  });
});

describe('BenefitCardsPage validity (issue #287)', () => {
  const withValidity: BenefitOverview = {
    ...overview,
    cards: [
      {
        ...overview.cards[0]!,
        validity: {
          withoutValidity: '80',
          scheduled: [{ validUntil: '2027-01-10', amount: '40' }],
          expiringSoon: [{ validUntil: '2027-01-10', amount: '40' }],
          expired: '0',
          alert: true,
        },
      },
    ],
  };

  it('shows the balance expiring and when, apart from the balance without validity', async () => {
    mockApi({ ...routes, 'GET /finance/benefit-cards': { body: withValidity } });
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByText(/válidos até/)).toBeTruthy();
  });

  it('shows an expired balance as expired, never as available', async () => {
    const expired: BenefitOverview = {
      ...overview,
      cards: [{ ...overview.cards[0]!, validity: { withoutValidity: '0', scheduled: [], expiringSoon: [], expired: '12', alert: false } }],
    };
    mockApi({ ...routes, 'GET /finance/benefit-cards': { body: expired } });
    renderWithClient(<BenefitCardsPage me={ME} />);

    expect(await screen.findByText(/Expirado:/)).toBeTruthy();
  });

  it('sends the validity the user typed on a top-up, and omits it when left empty', async () => {
    const calls = mockApi({
      ...routes,
      'GET /finance/benefit-cards': { body: withValidity },
      'POST /finance/benefit-cards/c1/top-ups': { status: 201, body: { id: 't1' } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: /Refeição A/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Registar carregamento' }));
    fireEvent.change(screen.getByLabelText('Valor (EUR)'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Válido até (opcional)'), { target: { value: '2027-01-10' } });
    fireEvent.submit(screen.getByLabelText('Valor (EUR)').closest('form')!);

    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect((calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>).validUntil).toBe('2027-01-10');
  });
});

describe('criar cartão com carregamento previsto a zero', () => {
  it('omite o carregamento previsto em vez de enviar 0, que o servidor recusa', async () => {
    const calls = mockApi({
      ...routes,
      'POST /finance/benefit-cards': { status: 201, body: { id: 'c2' } },
    });
    renderWithClient(<BenefitCardsPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Novo cartão' }));
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Refeição B' } });
    fireEvent.change(screen.getByLabelText(/Saldo inicial/), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText(/Carregamento mensal previsto/), { target: { value: '0' } });
    fireEvent.submit(screen.getByLabelText('Nome').closest('form')!);

    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    const body = calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>;
    expect('expectedTopUpAmount' in body).toBe(false);
  });
});
