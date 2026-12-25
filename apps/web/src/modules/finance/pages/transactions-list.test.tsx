// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TransactionsPage } from './TransactionsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { todayIso } from '../../../lib/format';
import type { Category, Transaction } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const categories: Category[] = [
  { id: 'exp-main', name: 'Alimentação', type: 'EXPENSE', parentId: null, path: 'Alimentação' },
  { id: 'exp-groc', name: 'Supermercado', type: 'EXPENSE', parentId: 'exp-main', path: 'Alimentação › Supermercado' },
  { id: 'exp-cafe', name: 'Cafés', type: 'EXPENSE', parentId: 'exp-main', path: 'Alimentação › Cafés' },
  { id: 'inc-main', name: 'Rendimentos', type: 'INCOME', parentId: null, path: 'Rendimentos' },
  { id: 'inc-sal', name: 'Salário', type: 'INCOME', parentId: 'inc-main', path: 'Rendimentos › Salário' },
];

function tx(over: Partial<Transaction> & Pick<Transaction, 'id' | 'description'>): Transaction {
  return {
    kind: 'EXPENSE',
    status: 'CLEARED',
    date: '2026-11-10',
    merchant: null,
    category: { id: 'exp-groc', name: 'Supermercado', type: 'EXPENSE' },
    accounts: [{ id: 'a-bank', name: 'Conta Corrente', kind: 'ASSET', amount: '-10.000000' }],
    amount: '10.000000',
    currency: 'EUR',
    refundLinked: '0.000000',
    installment: null,
    ...over,
  };
}

function baseRoutes(items: Transaction[], nextCursor: string | null = null) {
  return {
    'GET /finance/accounts': { body: [] },
    'GET /finance/categories/flat': { body: categories },
    'GET /finance/cards': { body: [] },
    'GET /finance/transactions?limit=100': { body: { items, nextCursor } },
  };
}

function renderPage() {
  return renderWithClient(<TransactionsPage me={ME} />);
}

describe('lista de transações', () => {
  it('sinal e rótulo seguem o tipo: receita soma, despesa subtrai, estorno soma e aparece como tal', async () => {
    mockApi(
      baseRoutes([
        tx({ id: 'e1', description: 'Mercado fictício', amount: '15.000000' }),
        tx({
          id: 'i1',
          description: 'Pagamento fictício',
          kind: 'INCOME',
          category: { id: 'inc-sal', name: 'Salário', type: 'INCOME' },
          amount: '2000.000000',
        }),
        tx({ id: 'r1', description: 'Devolução fictícia', reversalOfId: 'e1', amount: '15.000000' }),
      ]),
    );
    renderPage();

    const amounts = (await screen.findByText('Mercado fictício')).closest('tbody')!;
    const row = (name: string) => within(amounts).getByText(name).closest('tr') as HTMLElement;
    expect(row('Mercado fictício').querySelector('td.num')?.textContent).toMatch(/^−/);
    expect(row('Pagamento fictício').querySelector('td.num')?.textContent).toMatch(/^\+/);
    expect(within(row('Devolução fictícia')).getByText('Estorno')).toBeTruthy();
    expect(row('Devolução fictícia').querySelector('td.num')?.textContent).toMatch(/^\+/);
  });

  it('um estorno não tem seletor de categoria: a categoria não se muda sobre um lançamento de reversão', async () => {
    mockApi(baseRoutes([tx({ id: 'r1', description: 'Estorno fictício', reversalOfId: 'e9' })]));
    renderPage();

    await screen.findByText('Estorno fictício');
    expect(screen.queryByLabelText('Categoria de Estorno fictício')).toBeNull();
  });

  it('sem nada a mostrar, diz que não há movimentos', async () => {
    mockApi(baseRoutes([]));
    renderPage();

    expect(await screen.findByText('Sem transações.')).toBeTruthy();
    expect(screen.queryByText(/Nenhuma transação corresponde/)).toBeNull();
  });

  it('uma pesquisa sem resultados não diz que não há movimentos', async () => {
    mockApi({ ...baseRoutes([]), 'GET /finance/transactions?search=Cafe&limit=100': { body: { items: [], nextCursor: null } } });
    renderPage();

    await screen.findByText('Sem transações.');
    fireEvent.change(screen.getByLabelText('Pesquisar'), { target: { value: 'Cafe' } });
    expect(await screen.findByText('Nenhuma transação corresponde à pesquisa ou ao filtro.')).toBeTruthy();
    expect(screen.queryByText('Sem transações.')).toBeNull();
  });

  it('o filtro por tipo vai ao servidor', async () => {
    const calls = mockApi({
      ...baseRoutes([]),
      'GET /finance/transactions?kind=INCOME&limit=100': { body: { items: [], nextCursor: null } },
    });
    renderPage();

    await screen.findByText('Sem transações.');
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'INCOME' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/transactions?kind=INCOME&limit=100')).toBe(true));
  });

  it('a paginação avança com o cursor; uma página vazia não afirma que não há movimentos', async () => {
    const calls = mockApi({
      ...baseRoutes([tx({ id: 'e1', description: 'Primeiro fictício' })], 'c2'),
      'GET /finance/transactions?cursor=c2&limit=100': { body: { items: [], nextCursor: null } },
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Próxima página →' }));
    expect(await screen.findByText('Esta página não tem movimentos.')).toBeTruthy();
    expect(screen.queryByText('Sem transações.')).toBeNull();
    expect(calls.some((c) => c.path === '/finance/transactions?cursor=c2&limit=100')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '← Primeira página' }));
    expect(await screen.findByText('Primeiro fictício')).toBeTruthy();
  });

  it('a alteração de pesquisa volta à primeira página', async () => {
    const calls = mockApi({
      ...baseRoutes([tx({ id: 'e1', description: 'Primeiro fictício' })], 'c2'),
      'GET /finance/transactions?cursor=c2&limit=100': { body: { items: [], nextCursor: null } },
      'GET /finance/transactions?search=Mer&limit=100': { body: { items: [], nextCursor: null } },
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Próxima página →' }));
    await screen.findByText('Esta página não tem movimentos.');
    fireEvent.change(screen.getByLabelText('Pesquisar'), { target: { value: 'Mer' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/finance/transactions?search=Mer&limit=100')).toBe(true));
  });

  it('um despesa com reembolso mostra o valor reembolsado e abre o painel de reembolsos', async () => {
    mockApi({
      ...baseRoutes([tx({ id: 'e1', description: 'Jantar fictício', amount: '80.000000', refundLinked: '30.000000' })]),
      'GET /finance/transactions/e1/refunds': { body: { refunds: [] } },
    });
    renderPage();

    expect(await screen.findByText(/Reembolsado:/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ver reembolsos de Jantar fictício' }));
    expect(await screen.findByRole('region', { name: 'Reembolsos' })).toBeTruthy();
  });

  it('uma despesa sem reembolsos não oferece reembolso', async () => {
    mockApi(baseRoutes([tx({ id: 'e1', description: 'Taxi fictício' })]));
    renderPage();

    await screen.findByText('Taxi fictício');
    expect(screen.queryByRole('button', { name: /reembolso/i })).toBeNull();
  });

  it('uma receita oferece identificar um reembolso, mesmo sem ligações', async () => {
    mockApi(
      baseRoutes([
        tx({ id: 'i1', kind: 'INCOME', description: 'Depósito fictício', category: { id: 'inc-sal', name: 'Salário', type: 'INCOME' } }),
      ]),
    );
    renderPage();

    expect(await screen.findByRole('button', { name: 'Reembolso de Depósito fictício' })).toBeTruthy();
  });

  it('exportação: por omissão, do dia 1 do mês até hoje, em formato simples', async () => {
    mockApi(baseRoutes([]));
    renderPage();

    await screen.findByText('Sem transações.');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    const link = screen.getByRole('link', { name: 'Descarregar CSV' });
    const from = `${todayIso().slice(0, 8)}01`;
    expect(link.getAttribute('href')).toBe(`/api/v1/finance/reports/export/transactions?from=${from}&to=${todayIso()}&mode=simple`);
  });

  it('exportação: a pesquisa e o tipo acompanham o ficheiro e o modo contabilístico muda o formato', async () => {
    mockApi({
      ...baseRoutes([]),
      'GET /finance/transactions?search=Mer&kind=EXPENSE&limit=100': { body: { items: [], nextCursor: null } },
    });
    renderPage();

    await screen.findByText('Sem transações.');
    fireEvent.change(screen.getByLabelText('Pesquisar'), { target: { value: 'Mer' } });
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'EXPENSE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.change(screen.getByLabelText('Formato'), { target: { value: 'ledger' } });

    // The search reaches the export once the typing pauses (the same debounce as the list).
    await waitFor(() => expect(screen.getByRole('link', { name: 'Descarregar CSV' }).getAttribute('href')).toContain('search=Mer'));
    const href = screen.getByRole('link', { name: 'Descarregar CSV' }).getAttribute('href') ?? '';
    expect(href).toContain('mode=ledger');
    expect(href).toContain('kind=EXPENSE');
  });

  it('exportação com data inicial depois da final não gera ligação', async () => {
    mockApi(baseRoutes([]));
    renderPage();

    await screen.findByText('Sem transações.');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2030-01-10' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2030-01-01' } });

    expect(screen.queryByRole('link', { name: 'Descarregar CSV' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Descarregar CSV' }).disabled).toBe(true);
  });

  describe('mudar a categoria', () => {
    const coffee = tx({ id: 't1', description: 'Café fictício', category: { id: 'exp-groc', name: 'Supermercado', type: 'EXPENSE' } });

    it('muda a categoria, pede a proposta de regra e só cria a regra com confirmação', async () => {
      const calls = mockApi({
        ...baseRoutes([coffee]),
        'PATCH /finance/transactions/t1/category': { body: {} },
        'GET /finance/transactions/t1/rule-proposal': {
          body: {
            proposal: {
              matchType: 'STARTS_WITH',
              pattern: 'CAFE',
              categoryId: 'exp-cafe',
              similarCount: 3,
              truncated: false,
              conflictsWith: null,
            },
          },
        },
        'POST /finance/categorization/rules': { status: 201, body: {} },
      });
      renderPage();

      fireEvent.change(await screen.findByLabelText('Categoria de Café fictício'), { target: { value: 'exp-cafe' } });
      expect(await screen.findByRole('heading', { name: 'Criar regra para o futuro?' })).toBeTruthy();
      expect(screen.getByText('«CAFE»', { selector: 'strong' })).toBeTruthy();
      expect(screen.getByText(/3 movimento\(s\) já registados/)).toBeTruthy();
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ categoryId: 'exp-cafe' });
      expect(calls.some((c) => c.method === 'POST')).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: 'Criar regra' }));
      await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ matchType: 'STARTS_WITH', pattern: 'CAFE', categoryId: 'exp-cafe' });
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Criar regra para o futuro?' })).toBeNull());
    });

    // WEB-08-01: the failure was never shown.
    it('uma regra recusada diz porquê, e a proposta continua aberta', async () => {
      mockApi({
        ...baseRoutes([coffee]),
        'PATCH /finance/transactions/t1/category': { body: {} },
        'GET /finance/transactions/t1/rule-proposal': {
          body: {
            proposal: {
              matchType: 'STARTS_WITH',
              pattern: 'CAFE',
              categoryId: 'exp-cafe',
              similarCount: 1,
              truncated: false,
              conflictsWith: null,
            },
          },
        },
        'POST /finance/categorization/rules': { status: 422, body: { title: 'Recusado', status: 422, detail: 'Regra repetida fictícia.' } },
      });
      renderPage();

      fireEvent.change(await screen.findByLabelText('Categoria de Café fictício'), { target: { value: 'exp-cafe' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Criar regra' }));
      expect(await screen.findByText('Regra repetida fictícia.')).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Criar regra para o futuro?' })).toBeTruthy();
    });

    it('«Agora não» fecha a proposta sem criar regra', async () => {
      const calls = mockApi({
        ...baseRoutes([coffee]),
        'PATCH /finance/transactions/t1/category': { body: {} },
        'GET /finance/transactions/t1/rule-proposal': {
          body: {
            proposal: {
              matchType: 'STARTS_WITH',
              pattern: 'CAFE',
              categoryId: 'exp-cafe',
              similarCount: 1,
              truncated: false,
              conflictsWith: null,
            },
          },
        },
      });
      renderPage();

      fireEvent.change(await screen.findByLabelText('Categoria de Café fictício'), { target: { value: 'exp-cafe' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Agora não' }));
      expect(screen.queryByRole('heading', { name: 'Criar regra para o futuro?' })).toBeNull();
      expect(calls.some((c) => c.method === 'POST')).toBe(false);
    });

    it('a contagem é indicativa quando é truncada e avisa de regra conflituante', async () => {
      mockApi({
        ...baseRoutes([coffee]),
        'PATCH /finance/transactions/t1/category': { body: {} },
        'GET /finance/transactions/t1/rule-proposal': {
          body: {
            proposal: {
              matchType: 'STARTS_WITH',
              pattern: 'CAFE',
              categoryId: 'exp-cafe',
              similarCount: 50,
              truncated: true,
              conflictsWith: { id: 'r9', name: 'Cafetaria' },
            },
          },
        },
      });
      renderPage();

      fireEvent.change(await screen.findByLabelText('Categoria de Café fictício'), { target: { value: 'exp-cafe' } });
      expect(await screen.findByText(/Pelo menos 50 movimento\(s\)/)).toBeTruthy();
      expect(screen.getByText(/já existe a regra «Cafetaria» com outra categoria/)).toBeTruthy();
    });

    it('sem proposta, a alteração não abre nada', async () => {
      const calls = mockApi({
        ...baseRoutes([coffee]),
        'PATCH /finance/transactions/t1/category': { body: {} },
        'GET /finance/transactions/t1/rule-proposal': { body: { proposal: null } },
      });
      renderPage();

      fireEvent.change(await screen.findByLabelText('Categoria de Café fictício'), { target: { value: 'exp-cafe' } });
      await waitFor(() => expect(calls.some((c) => c.path === '/finance/transactions/t1/rule-proposal')).toBe(true));
      expect(screen.queryByRole('heading', { name: 'Criar regra para o futuro?' })).toBeNull();
    });

    it('uma recusa ao mudar a categoria aparece no ecrã e não cria proposta', async () => {
      mockApi({
        ...baseRoutes([coffee]),
        'PATCH /finance/transactions/t1/category': {
          status: 422,
          body: { type: 'x', title: 'Categoria inválida', status: 422, detail: 'Categoria de outro tipo' },
        },
      });
      renderPage();

      fireEvent.change(await screen.findByLabelText('Categoria de Café fictício'), { target: { value: 'exp-cafe' } });
      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(screen.getByText('Categoria de outro tipo')).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'Criar regra para o futuro?' })).toBeNull();
    });
  });

  it('asks the server once for the search typed in a pause, not once per key (WEB-08-18)', async () => {
    const calls = mockApi(baseRoutes([tx({ id: 'x1', description: 'Mercado fictício' })]));
    renderPage();
    await screen.findByText('Mercado fictício');

    const box = screen.getByLabelText('Pesquisar');
    fireEvent.change(box, { target: { value: 'm' } });
    fireEvent.change(box, { target: { value: 'me' } });
    fireEvent.change(box, { target: { value: 'mer' } });

    await waitFor(() => expect(calls.some((c) => c.path.includes('search=mer'))).toBe(true));
    expect(calls.some((c) => c.path.includes('search=m&') || c.path.endsWith('search=m'))).toBe(false);
    expect(calls.some((c) => c.path.includes('search=me&') || c.path.endsWith('search=me'))).toBe(false);
  });
});
