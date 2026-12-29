/**
 * The tools. Each one maps to an existing API route and a projection
 * (projections.ts). All but one only read. The one writing tool sends a fiscal QR
 * to the review pile (ADR-0037): it never creates a movement or a payment.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ErpBadRequestError, type ErpClient, type Query } from './erp-client';
import * as view from './projections';

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD.');
const UUID = z.string().uuid();
const LIMIT = z.number().int().min(1).max(100);
const CURSOR = z.string().max(64);

const CALENDAR_MAX_DAYS = 366;

/**
 * Repeat key of a recorded price (ADR-0056). A client that retries after a lost answer sends the same
 * arguments, so the API stores the price once. The hour keeps a later, real observation apart.
 */
function priceRepeatKey(itemId: string, price: string, currency: string): string {
  const hour = new Date().toISOString().slice(0, 13);
  return createHash('sha256').update(`${itemId}|${price}|${currency}|${hour}`).digest('hex');
}

/** Days in an inclusive range of civil dates, or null when a date does not exist. */
function dayCount(from: string, to: string): number | null {
  const parse = (v: string): number | null => {
    const [y, m, d] = v.split('-').map(Number) as [number, number, number];
    const t = Date.UTC(y, m - 1, d);
    const back = new Date(t);
    return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? t : null;
  };
  const a = parse(from);
  const b = parse(to);
  if (a === null || b === null) return null;
  return (b - a) / 86_400_000 + 1;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  /** Zod raw shape: the MCP SDK validates the arguments with it before the call. */
  inputSchema: z.ZodRawShape;
  /** True only for the inbox submission (ADR-0037) and the AI price record (ADR-0056). Every other tool is read-only. */
  write?: boolean;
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
      const [accounts, totals] = await Promise.all([erp.get('/finance/accounts', token), erp.get('/finance/accounts/totals', token)]);
      return { accounts: view.projectAccounts(accounts), totalsByCurrency: view.projectTotals(totals) };
    },
  },
  {
    name: 'list_categories',
    title: 'Categorias',
    description: 'Lista as categorias ativas do household, com o nome da categoria-mãe quando existe.',
    inputSchema: {},
    run: single(
      () => '/finance/categories/flat',
      () => undefined,
      view.projectCategories,
    ),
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
    run: single(() => '/finance/transactions', movementQuery, view.projectMovements),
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
    run: single(
      () => '/finance/transactions',
      (args) => ({ ...movementQuery(args), kind: args.kind as string }),
      view.projectMovements,
    ),
  },
  {
    name: 'list_cards',
    title: 'Cartões',
    description: 'Lista os cartões de crédito com limite, dívida atual e limite disponível.',
    inputSchema: {},
    run: single(
      () => '/finance/cards',
      () => undefined,
      view.projectCards,
    ),
  },
  {
    name: 'get_card_statements',
    title: 'Faturas de um cartão',
    description: 'Lista as faturas de um cartão (datas, totais, pago, em aberto e estado).',
    inputSchema: { cardId: UUID },
    run: single(
      (args) => `/finance/cards/${args.cardId as string}/statements`,
      () => undefined,
      view.projectStatements,
    ),
  },
  {
    name: 'get_budget_status',
    title: 'Orçamentos do mês',
    description: 'Mostra o estado dos orçamentos de um mês (por omissão, o mês atual do household): planeado, gasto e disponível.',
    inputSchema: {
      month: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use AAAA-MM.')
        .optional(),
    },
    run: single(
      () => '/finance/budgets/status',
      (args) => ({ month: args.month ? `${args.month as string}-01` : undefined }),
      view.projectBudgetStatus,
    ),
  },
  {
    name: 'list_contracts',
    title: 'Contratos',
    description: 'Lista os contratos ativos e inativos, com o fornecedor, o preço esperado hoje e o número de cobranças.',
    inputSchema: {},
    run: single(
      () => '/finance/contracts',
      () => undefined,
      view.projectContracts,
    ),
  },
  {
    name: 'list_calendar',
    title: 'Calendário financeiro',
    description:
      'Lista os eventos do calendário financeiro entre duas datas (vencimentos, faturas, cobranças previstas, movimentos manuais), com o estado e o valor em aberto. Máximo de 366 dias por pedido.',
    inputSchema: { from: DATE, to: DATE },
    run: async (erp, token, args) => {
      const from = args.from as string;
      const to = args.to as string;
      // Refused here, before the API: an inverted or too long range is a request error, not a server failure.
      const days = dayCount(from, to);
      if (days === null || days < 1 || days > CALENDAR_MAX_DAYS) {
        throw new ErpBadRequestError(`o intervalo tem de ir de uma data a outra posterior, com no máximo ${CALENDAR_MAX_DAYS} dias`);
      }
      return view.projectCalendar(await erp.get('/finance/calendar', token, { from, to }));
    },
  },
  {
    name: 'list_recurring_rules',
    title: 'Vencimentos recorrentes',
    description: 'Lista as regras recorrentes do household (contas e cobranças previstas), com o valor esperado e as próximas cobranças.',
    inputSchema: {},
    run: single(
      () => '/finance/recurring',
      () => undefined,
      view.projectRecurring,
    ),
  },
  {
    name: 'list_investments',
    title: 'Investimentos',
    description: 'Lista as carteiras e os ativos de investimento do household. Filtro opcional por estado (ACTIVE ou ARCHIVED).',
    inputSchema: { status: z.enum(['ACTIVE', 'ARCHIVED']).optional() },
    run: async (erp, token, args) => {
      const query = { status: args.status as string | undefined };
      const [portfolios, assets] = await Promise.all([
        erp.get('/finance/investments/portfolios', token, query),
        erp.get('/finance/investments/assets', token, query),
      ]);
      return { portfolios: view.projectPortfolios(portfolios), assets: view.projectAssets(assets) };
    },
  },
  {
    name: 'list_price_items',
    title: 'Produtos com preço acompanhado',
    description:
      'Lista os produtos acompanhados do household, com o último preço, o preço-alvo, o estado (ACTIVE ou PAUSED), a última leitura e, se falhou ou está à espera, o motivo em lastFailureReason.',
    inputSchema: {},
    run: single(
      () => '/price-tracking/items',
      () => undefined,
      view.projectPriceItems,
    ),
  },
  {
    name: 'get_price_history',
    title: 'Histórico de preços de um produto',
    description:
      'Devolve os preços observados de um produto acompanhado, do mais antigo para o mais recente. Por omissão, os 100 mais recentes. A origem «ai» é um preço indicado por uma IA, não verificado pelo sistema.',
    inputSchema: { itemId: UUID, limit: LIMIT.optional() },
    run: async (erp, token, args) =>
      view.projectPriceHistory(
        await erp.get(`/price-tracking/items/${args.itemId as string}/observations`, token),
        (args.limit as number | undefined) ?? 100,
      ),
  },
  {
    name: 'list_price_alerts',
    title: 'Alertas de preço',
    description:
      'Lista os alertas de preço do household, do mais recente para o mais antigo: TARGET_REACHED (chegou ao preço-alvo) e PRICE_DROP (o preço desceu). Por omissão, os 50 mais recentes.',
    inputSchema: { limit: LIMIT.optional() },
    run: async (erp, token, args) =>
      view.projectPriceAlerts(await erp.get('/price-tracking/alerts', token), (args.limit as number | undefined) ?? 50),
  },
  {
    name: 'submit_fiscal_qr',
    title: 'Enviar QR fiscal para revisão',
    description:
      'Envia o texto de um QR de uma fatura portuguesa para a pilha de documentos por rever do household. Não cria despesas, movimentos nem pagamentos: o utilizador revê e decide depois. Repetir o mesmo documento não o duplica.',
    inputSchema: { raw: z.string().trim().min(1).max(2000) },
    write: true,
    run: async (erp, token, args) => view.projectInboxReceipt(await erp.post('/finance/documents/inbox/qr', token, { raw: args.raw })),
  },
  {
    name: 'record_price',
    title: 'Registar preço observado',
    description:
      'Acrescenta um preço observado ao histórico de um produto acompanhado do household. Passa a ser o último preço do produto e gera os mesmos alertas que a verificação automática (queda de preço e preço-alvo atingido). Não altera o preço-alvo. Fica marcado como registado pela IA. Repetir o mesmo preço na mesma hora não o duplica.',
    inputSchema: {
      itemId: z.string().uuid(),
      price: z.string().regex(/^\d{1,14}(\.\d{1,6})?$/),
      currency: z.string().regex(/^[A-Z]{3}$/),
    },
    write: true,
    run: async (erp, token, args) =>
      view.projectPriceObservation(
        await erp.post(`/price-tracking/items/${args.itemId as string}/observations`, token, {
          price: args.price,
          currency: args.currency,
          idempotencyKey: priceRepeatKey(args.itemId as string, args.price as string, args.currency as string),
        }),
      ),
  },
];
