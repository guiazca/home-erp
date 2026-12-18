/**
 * The read-only tools. Each one maps to an existing API route and a projection
 * (projections.ts). Writing tools will be added here later, behind their own
 * approval (phase 2); nothing in this file writes.
 */
import { z } from 'zod';
import type { ErpClient, Query } from './erp-client';
import * as view from './projections';

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD.');
const UUID = z.string().uuid();
const LIMIT = z.number().int().min(1).max(100);
const CURSOR = z.string().max(64);

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  /** Zod raw shape: the MCP SDK validates the arguments with it before the call. */
  inputSchema: z.ZodRawShape;
  /** Calls the API with the caller's token and returns the allow-listed result. */
  run(erp: ErpClient, token: string, args: Record<string, unknown>): Promise<unknown>;
}

/** A tool that is one API route, with its projection. */
function single(
  path: (args: Record<string, unknown>) => string,
  query: (args: Record<string, unknown>) => Query | undefined,
  project: (raw: unknown) => unknown,
): ToolDefinition['run'] {
  return async (erp, token, args) => project(await erp.get(path(args), token, query(args)));
}

const movementQuery = (args: Record<string, unknown>): Query => ({
  from: args.from as string | undefined,
  to: args.to as string | undefined,
  accountId: args.accountId as string | undefined,
  categoryId: args.categoryId as string | undefined,
  search: args.search as string | undefined,
  limit: args.limit as number | undefined,
  cursor: args.cursor as string | undefined,
});

export const TOOLS: ToolDefinition[] = [
  {
    name: 'list_accounts',
    title: 'Contas e saldos',
    description: 'Lista as contas do household com o saldo de cada uma e os totais por moeda.',
    inputSchema: {},
    run: async (erp, token) => {
      const [accounts, totals] = await Promise.all([erp.get('/accounts', token), erp.get('/accounts/totals', token)]);
      return { accounts: view.projectAccounts(accounts), totalsByCurrency: view.projectTotals(totals) };
    },
  },
  {
    name: 'list_categories',
    title: 'Categorias',
    description: 'Lista as categorias ativas do household, com o nome da categoria-mãe quando existe.',
    inputSchema: {},
    run: single(() => '/categories/flat', () => undefined, view.projectCategories),
  },
  {
    name: 'list_movements',
    title: 'Movimentos',
    description:
      'Lista movimentos (despesas, receitas, transferências, pagamentos de fatura, ajustes) por período, conta, categoria ou texto. Paginado: use nextCursor para a página seguinte.',
    inputSchema: {
      from: DATE.optional(),
      to: DATE.optional(),
      accountId: UUID.optional(),
      categoryId: UUID.optional(),
      search: z.string().max(100).optional(),
      limit: LIMIT.optional(),
      cursor: CURSOR.optional(),
    },
    run: single(() => '/transactions', movementQuery, view.projectMovements),
  },
  {
    name: 'list_income_expenses',
    title: 'Receitas e despesas',
    description: 'Lista só as receitas (INCOME) ou só as despesas (EXPENSE) do household, por período. Paginado como list_movements.',
    inputSchema: {
      kind: z.enum(['INCOME', 'EXPENSE']),
      from: DATE.optional(),
      to: DATE.optional(),
      limit: LIMIT.optional(),
      cursor: CURSOR.optional(),
    },
    run: single(() => '/transactions', (args) => ({ ...movementQuery(args), kind: args.kind as string }), view.projectMovements),
  },
  {
    name: 'list_cards',
    title: 'Cartões',
    description: 'Lista os cartões de crédito com limite, dívida atual e limite disponível.',
    inputSchema: {},
    run: single(() => '/cards', () => undefined, view.projectCards),
  },
  {
    name: 'get_card_statements',
    title: 'Faturas de um cartão',
    description: 'Lista as faturas de um cartão (datas, totais, pago, em aberto e estado).',
    inputSchema: { cardId: UUID },
    run: single((args) => `/cards/${args.cardId as string}/statements`, () => undefined, view.projectStatements),
  },
  {
    name: 'get_budget_status',
    title: 'Orçamentos do mês',
    description: 'Mostra o estado dos orçamentos de um mês (por omissão, o mês atual do household): planeado, gasto e disponível.',
    inputSchema: { month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use AAAA-MM.').optional() },
    run: single(
      () => '/budgets/status',
      (args) => ({ month: args.month ? `${args.month as string}-01` : undefined }),
      view.projectBudgetStatus,
    ),
  },
  {
    name: 'list_contracts',
    title: 'Contratos',
    description: 'Lista os contratos ativos e inativos, com o fornecedor, o preço esperado hoje e o número de cobranças.',
    inputSchema: {},
    run: single(() => '/contracts', () => undefined, view.projectContracts),
  },
  {
    name: 'list_calendar',
    title: 'Calendário financeiro',
    description: 'Lista os eventos do calendário financeiro entre duas datas (vencimentos, faturas, cobranças previstas, movimentos manuais), com o estado e o valor em aberto. Máximo de 366 dias por pedido.',
    inputSchema: { from: DATE, to: DATE },
    run: single(() => '/calendar', (args) => ({ from: args.from as string, to: args.to as string }), view.projectCalendar),
  },
  {
    name: 'list_recurring_rules',
    title: 'Vencimentos recorrentes',
    description: 'Lista as regras recorrentes do household (contas e cobranças previstas), com o valor esperado e as próximas cobranças.',
    inputSchema: {},
    run: single(() => '/recurring', () => undefined, view.projectRecurring),
  },
  {
    name: 'list_investments',
    title: 'Investimentos',
    description: 'Lista as carteiras e os ativos de investimento do household. Filtro opcional por estado (ACTIVE ou ARCHIVED).',
    inputSchema: { status: z.enum(['ACTIVE', 'ARCHIVED']).optional() },
    run: async (erp, token, args) => {
      const query = { status: args.status as string | undefined };
      const [portfolios, assets] = await Promise.all([
        erp.get('/investments/portfolios', token, query),
        erp.get('/investments/assets', token, query),
      ]);
      return { portfolios: view.projectPortfolios(portfolios), assets: view.projectAssets(assets) };
    },
  },
];
