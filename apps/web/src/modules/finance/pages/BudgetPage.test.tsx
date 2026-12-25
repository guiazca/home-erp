// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BudgetPage } from './BudgetPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { BudgetCurrencyStatus, BudgetLineStatus, BudgetStatus, Category } from '../../../lib/api';
import { currentMonth } from '../../../lib/format';
import { shiftMonth } from '../../../lib/calendar';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MONTH = currentMonth();
const STATUS_URL = `GET /finance/budgets/status?month=${MONTH}-15`;

const categories: Category[] = [
  { id: 'main-food', name: 'Alimentação', type: 'EXPENSE', parentId: null, path: 'Alimentação' },
  { id: 'c-groceries', name: 'Supermercado', type: 'EXPENSE', parentId: 'main-food', path: 'Alimentação › Supermercado' },
  { id: 'c-salary', name: 'Salário', type: 'INCOME', parentId: null, path: 'Salário' },
];

function line(over: Partial<BudgetLineStatus> = {}): BudgetLineStatus {
  return {
    categoryId: 'c-groceries',
    categoryName: 'Supermercado',
    planned: '200.000000',
    spent: '150.000000',
    grossSpent: '150.000000',
    refunded: '0.000000',
    available: '50.000000',
    committed: '0.000000',
    availableAfterCommitted: '50.000000',
    usedPercent: '75.00',
    status: 'OK',
    ...over,
  };
}

function currency(over: Partial<BudgetCurrencyStatus> & { lines?: BudgetLineStatus[] } = {}): BudgetCurrencyStatus {
  return {
    currency: 'EUR',
    lines: [line()],
    totals: {
      planned: '200.000000',
      spent: '150.000000',
      available: '50.000000',
      committed: '0.000000',
      usedPercent: '75.00',
      status: 'OK',
      unbudgetedSpend: '0.000000',
      totalSpent: '150.000000',
      totalGross: '150.000000',
      totalRefunded: '0.000000',
    },
    ...over,
  };
}

function status(byCurrency: BudgetCurrencyStatus[]): BudgetStatus {
  return { exists: true, period: { from: `${MONTH}-01`, to: `${MONTH}-30` }, currencies: byCurrency.map((c) => c.currency), byCurrency };
}

const baseRoutes = {
  'GET /finance/categories/flat': { body: categories },
};

describe('BudgetPage', () => {
  it('sem limites nem despesas no mês, diz isso e não mostra secções', async () => {
    mockApi({ ...baseRoutes, [STATUS_URL]: { body: status([]) } });
    renderWithClient(<BudgetPage me={ME} />);

    expect(await screen.findByText('Sem limites nem despesas neste mês.')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: 'EUR' })).toBeNull();
  });

  it('cada moeda tem a sua secção: EUR e BRL nunca se somam', async () => {
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: {
        body: status([
          currency({ currency: 'EUR' }),
          currency({
            currency: 'BRL',
            lines: [
              line({
                categoryId: 'c-groceries',
                categoryName: 'Supermercado',
                planned: '1000.000000',
                spent: '100.000000',
                available: '900.000000',
              }),
            ],
            totals: {
              planned: '1000.000000',
              spent: '100.000000',
              available: '900.000000',
              committed: '0.000000',
              usedPercent: '10.00',
              status: 'OK',
              unbudgetedSpend: '0.000000',
              totalSpent: '100.000000',
              totalGross: '100.000000',
              totalRefunded: '0.000000',
            },
          }),
        ]),
      },
    });
    renderWithClient(<BudgetPage me={ME} />);

    expect(await screen.findByRole('heading', { level: 2, name: 'EUR' })).toBeTruthy();
    const brl = screen.getByRole('heading', { level: 2, name: 'BRL' }).closest('section') as HTMLElement;
    // pt-PT não agrupa milhares com quatro dígitos: «1000,00» ou «1.000,00» conforme a versão do Intl.
    expect(within(brl).getByText('Orçamentado').parentElement?.textContent).toMatch(/1\D?000,00/);
    expect(within(brl).queryByText(/200,00/)).toBeNull();
  });

  it('mostra o estado com rótulo textual, não só com cor', async () => {
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: {
        body: status([
          currency({
            lines: [
              line({ categoryId: 'a', categoryName: 'Lazer', status: 'NEAR', usedPercent: '85.00', available: '30.000000' }),
              line({ categoryId: 'b', categoryName: 'Viagens', status: 'OVER', usedPercent: '120.00', available: '-40.000000' }),
            ],
            totals: {
              planned: '400.000000',
              spent: '440.000000',
              available: '-40.000000',
              committed: '0.000000',
              usedPercent: '110.00',
              status: 'OVER',
              unbudgetedSpend: '0.000000',
              totalSpent: '440.000000',
              totalGross: '440.000000',
              totalRefunded: '0.000000',
            },
          }),
        ]),
      },
    });
    renderWithClient(<BudgetPage me={ME} />);

    expect(await screen.findByText('Lazer')).toBeTruthy();
    expect(screen.getByText('Perto do limite (80%)')).toBeTruthy();
    expect(screen.getByText('Limite atingido', { selector: '.badge' })).toBeTruthy();
    // Disponível negativo mostra «Excedido» na linha, mesmo com o rótulo do estado noutro sítio.
    expect(screen.getByText('Excedido')).toBeTruthy();
    // UI-031: percentagens no formato regional, como os montantes.
    expect(screen.getByRole('img', { name: /^120,0\s?% usado$/ })).toBeTruthy();
    expect(screen.getByText(/^110,0\s?% do total orçamentado$/)).toBeTruthy();
    expect(screen.getByText(/· 120,0\s?%$/)).toBeTruthy();
    expect(screen.queryByText(/120\.00%/)).toBeNull();
  });

  it('explica o gasto sem limite, sem o inventar quando é zero', async () => {
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: {
        body: status([
          currency({
            totals: {
              planned: '200.000000',
              spent: '150.000000',
              available: '50.000000',
              committed: '0.000000',
              usedPercent: '75.00',
              status: 'OK',
              unbudgetedSpend: '35.000000',
              totalSpent: '185.000000',
              totalGross: '185.000000',
              totalRefunded: '0.000000',
            },
          }),
        ]),
      },
    });
    renderWithClient(<BudgetPage me={ME} />);

    expect(await screen.findByText(/Gasto em categorias sem limite/)).toBeTruthy();
    expect(screen.getByText(/total do mês/)).toBeTruthy();
  });

  it('sem gasto fora dos limites não mostra a linha de gasto sem limite', async () => {
    mockApi({ ...baseRoutes, [STATUS_URL]: { body: status([currency()]) } });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByRole('heading', { level: 2, name: 'EUR' });
    expect(screen.queryByText(/Gasto em categorias sem limite/)).toBeNull();
  });

  it('mostra reembolsos e o valor ainda esperado, com a nota de que não conta para os alertas', async () => {
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: {
        body: status([
          currency({
            lines: [line({ refunded: '20.000000', grossSpent: '170.000000', committed: '40.000000' })],
            totals: {
              planned: '200.000000',
              spent: '150.000000',
              available: '50.000000',
              committed: '40.000000',
              usedPercent: '75.00',
              status: 'OK',
              unbudgetedSpend: '0.000000',
              totalSpent: '150.000000',
              totalGross: '170.000000',
              totalRefunded: '20.000000',
            },
          }),
        ]),
      },
    });
    renderWithClient(<BudgetPage me={ME} />);

    expect(await screen.findByText(/Gasto bruto .* reembolsos .* conta o líquido/)).toBeTruthy();
    expect(screen.getByText(/Ainda esperado este mês/)).toBeTruthy();
    expect(screen.getByText(/não conta para os alertas/)).toBeTruthy();
  });

  it('o mês anterior pede ao servidor o mês anterior', async () => {
    const previous = previousMonth(MONTH);
    const calls = mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([]) },
      [`GET /finance/budgets/status?month=${previous}-15`]: { body: status([]) },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByText('Sem limites nem despesas neste mês.');
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }));

    await waitFor(() => expect(calls.some((c) => c.path === `/finance/budgets/status?month=${previous}-15`)).toBe(true));
    expect(screen.getByRole('button', { name: 'Mês atual' })).toBeTruthy();
  });

  it('o seletor só mostra categorias de despesa que são subcategorias', async () => {
    mockApi({ ...baseRoutes, [STATUS_URL]: { body: status([]) } });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByText('Sem limites nem despesas neste mês.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo limite' }));

    const select = screen.getByLabelText('Categoria de despesa');
    const options = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Escolher…', 'Alimentação › Supermercado']);
  });

  it('guardar um limite envia o valor em formato decimal da API, com o mês e a moeda', async () => {
    const calls = mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([]) },
      'PUT /finance/budgets/limits': { body: {} },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByText('Sem limites nem despesas neste mês.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo limite' }));
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar limite' });
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Categoria de despesa'), { target: { value: 'c-groceries' } });
    expect(submit.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '1.234,5' } });
    fireEvent.click(submit);

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      month: `${MONTH}-15`,
      categoryId: 'c-groceries',
      currency: 'EUR',
      plannedAmount: '1234.5',
    });
  });

  it('um valor ilegível não chega à API', async () => {
    const calls = mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([]) },
      'PUT /finance/budgets/limits': { body: {} },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByText('Sem limites nem despesas neste mês.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo limite' }));
    fireEvent.change(screen.getByLabelText('Categoria de despesa'), { target: { value: 'c-groceries' } });
    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '12,345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar limite' }));

    // A casa explica a recusa no próprio campo; nada chega à API.
    expect(screen.getByText(/EUR aceita no máximo 2 casas decimais/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('a recusa da API aparece no formulário e não fecha o formulário', async () => {
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([]) },
      'PUT /finance/budgets/limits': {
        status: 422,
        body: { type: 'x', title: 'Limite inválido', status: 422, detail: 'O limite tem de ser positivo.' },
      },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByText('Sem limites nem despesas neste mês.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo limite' }));
    fireEvent.change(screen.getByLabelText('Categoria de despesa'), { target: { value: 'c-groceries' } });
    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar limite' }));

    expect(await screen.findByText('O limite tem de ser positivo.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Novo limite mensal' })).toBeTruthy();
  });

  it('uma recusa com código mostra o texto do catálogo, não o detail do servidor', async () => {
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([]) },
      'PUT /finance/budgets/limits': {
        status: 403,
        body: { type: 'x', title: 'Proibido', status: 403, detail: 'Texto em bruto do servidor', messageCode: 'AUTH_ACCESS_READ_ONLY' },
      },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByText('Sem limites nem despesas neste mês.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo limite' }));
    fireEvent.change(screen.getByLabelText('Categoria de despesa'), { target: { value: 'c-groceries' } });
    fireEvent.change(screen.getByLabelText('Limite'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar limite' }));

    expect(await screen.findByText('O seu acesso é só de leitura.')).toBeTruthy();
    expect(screen.queryByText('Texto em bruto do servidor')).toBeNull();
  });

  it('editar um limite começa com o valor guardado e envia o novo', async () => {
    const calls = mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([currency()]) },
      'PUT /finance/budgets/limits': { body: {} },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByRole('heading', { level: 2, name: 'EUR' });
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite' }));
    const field = screen.getByLabelText<HTMLInputElement | HTMLSelectElement>('Novo limite (EUR)');
    expect(field.value).toBe('200,00');

    fireEvent.change(field, { target: { value: '250' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ categoryId: 'c-groceries', currency: 'EUR', plannedAmount: '250' });
  });

  // WEB-03-01: with both months in cache nothing unmounts, and the field kept the limit of the other month.
  it('ao mudar para um mês já em cache, editar começa com o limite desse mês', async () => {
    const previous = shiftMonth(MONTH, -1);
    const calls = mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([currency()]) },
      [`GET /finance/budgets/status?month=${previous}-15`]: { body: status([currency({ lines: [line({ planned: '150.000000' })] })]) },
      'PUT /finance/budgets/limits': { body: {} },
    });
    renderWithClient(<BudgetPage me={ME} />);
    await screen.findByText(/de 200,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await screen.findByText(/de 150,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Mês seguinte' }));
    await screen.findByText(/de 200,00/);
    // The form is left open on the way back: it belongs to the month where it was opened.
    fireEvent.click(screen.getByRole('button', { name: 'Editar limite' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await screen.findByText(/de 150,00/);
    expect(screen.queryByLabelText('Novo limite (EUR)')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Editar limite' }));
    expect(screen.getByLabelText<HTMLInputElement>('Novo limite (EUR)').value).toBe('150,00');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const sent = calls.find((c) => c.method === 'PUT')?.body as { month: string; plannedAmount: string };
    expect(sent.month).toBe(`${previous}-15`);
    expect(Number(sent.plannedAmount)).toBe(150);
  });

  it('depois de guardar, editar outra vez começa com o limite novo', async () => {
    let planned = '200.000000';
    mockApi({
      ...baseRoutes,
      [STATUS_URL]: () => ({ body: status([currency({ lines: [line({ planned })] })]) }),
      'PUT /finance/budgets/limits': () => {
        planned = '250.000000';
        return { body: {} };
      },
    });
    renderWithClient(<BudgetPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar limite' }));
    fireEvent.change(screen.getByLabelText('Novo limite (EUR)'), { target: { value: '260' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await screen.findByText(/de 250,00/);

    fireEvent.click(screen.getByRole('button', { name: 'Editar limite' }));
    expect(screen.getByLabelText<HTMLInputElement>('Novo limite (EUR)').value).toBe('250,00');
  });

  it('eliminar um limite pede confirmação e não altera as despesas', async () => {
    const calls = mockApi({
      ...baseRoutes,
      [STATUS_URL]: { body: status([currency()]) },
      [`DELETE /finance/budgets/limits?month=${MONTH}-15&categoryId=c-groceries&currency=EUR`]: { status: 204 },
    });
    renderWithClient(<BudgetPage me={ME} />);

    await screen.findByRole('heading', { level: 2, name: 'EUR' });
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar limite' }));
    expect(screen.getByText(/As despesas registadas não são alteradas/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar limite' }));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });
});

/** Mês anterior, em AAAA-MM, sem depender do fuso da máquina. */
function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y!, m! - 2, 1));
  return d.toISOString().slice(0, 7);
}
