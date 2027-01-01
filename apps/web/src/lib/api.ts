import i18next from '../i18n';
import type { Reason } from './problem-text';

/**
 * Cliente da API.
 *
 * Provisório: escrito à mão para desbloquear o frontend. O ADR-0008 decide que
 * o cliente definitivo é GERADO a partir do OpenAPI publicado pelo backend —
 * está por fazer, e é dívida técnica registada, não uma mudança de decisão.
 */

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  errors?: Record<string, string[]>;
  correlationId?: string;
  /** Machine-readable reason for the refusals the screens treat specially (e.g. CARD_PAYMENT_BANK_EXPENSE). */
  code?: string;
  /** Stable key of the catalog `errors` (packages/i18n): translate it rather than show `detail`. */
  messageCode?: string;
  /** Values for the placeholders of the catalog text of `messageCode`. */
  messageParams?: Record<string, string | number>;
  /** Parallel to `errors`: the catalog code of each message, or null for a custom one. */
  fieldCodes?: Record<string, (string | null)[]>;
}

export class ApiError extends Error {
  constructor(
    readonly problem: ProblemDetails,
    readonly status: number,
  ) {
    super(problem.detail ?? problem.title);
    this.name = 'ApiError';
  }
}

export class NetworkError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'NetworkError';
  }
}

/** Base path of the API. The app's requests and the image URLs it builds both use it. */
export const API_BASE = '/api/v1';
const BASE = API_BASE;

/** Statuses that mean the request never got a usable answer from the server (proxy or gateway). */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** Title of a failed answer by status; a generic catalog text when the status has none (never the raw code). */
function statusTitle(status: number): string {
  return i18next.exists(`api.status.${status}`, { ns: 'labels' })
    ? i18next.t(`api.status.${status}`, { ns: 'labels' })
    : i18next.t('api.requestFailed', { ns: 'labels' });
}

/**
 * Only a failure to reach the server or to read its answer is a network error.
 * Anything thrown by the code around it is a bug and must not be shown as one.
 */
async function reachingServer<R>(step: () => Promise<R>): Promise<R> {
  try {
    return await step();
  } catch (e) {
    if (e instanceof TypeError) {
      // The screen shows the same message whatever failed; the cause is kept for
      // the error object and for the console (#179), so a flaky failure can be explained.
      console.warn(`[api] pedido sem resposta: ${String(e)}`);
      throw new NetworkError(i18next.t('api.connectionLost', { ns: 'labels' }), { cause: e });
    }
    throw e;
  }
}

/** A body that is not JSON (a 504 page from the proxy, for instance) parses to null. */
function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The problem an error answer describes, or a minimal one built from the HTTP status
 * when the answer has no JSON object to describe (empty, HTML, or `null`).
 */
function problemOf(status: number, data: unknown): ProblemDetails {
  if (typeof data === 'object' && data !== null) return data as ProblemDetails;
  // Only a gateway status says the server could not be reached; any other status came from the server.
  const unreachable = GATEWAY_STATUSES.has(status);
  return {
    type: 'https://example.com/errors/network',
    title: statusTitle(status),
    status,
    ...(unreachable ? { detail: i18next.t('NETWORK_UNAVAILABLE', { ns: 'errors' }), messageCode: 'NETWORK_UNAVAILABLE' } : {}),
  };
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  // The idempotency key travels in the body (the server reads it there), never as a header.
  // A file goes as it is: the server reads its type and its name from the headers.
  const file = body instanceof File ? body : null;
  const headers: Record<string, string> = file
    ? { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) }
    : body
      ? { 'Content-Type': 'application/json' }
      : {};

  const response = await reachingServer(() =>
    fetch(`${BASE}${path}`, {
      method,
      // O cookie de sessão é HttpOnly; o browser envia-o, o JS nunca lhe toca.
      credentials: 'include',
      headers,
      body: file ?? (body ? JSON.stringify(body) : undefined),
      signal,
    }),
  );

  if (response.status === 204) return undefined as T;

  // 401: no valid session (when signing in, wrong credentials). App.tsx reacts if
  // someone is signed in. Before the body is read: a proxy may not answer JSON.
  if (response.status === 401) window.dispatchEvent(new Event('home-erp:unauthorized'));

  const data = parseBody(await reachingServer(() => response.text()));

  if (!response.ok) {
    const problem = problemOf(response.status, data);
    // Restauro em curso: a aplicação mostra o ecrã de manutenção (ver App.tsx).
    if (response.status === 503 && typeof problem.type === 'string' && problem.type.endsWith('/maintenance')) {
      window.dispatchEvent(new Event('home-erp:maintenance'));
    }
    throw new ApiError(problem, response.status);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  /** Sends one file as the whole body, with the same errors as any other request. */
  upload: <T>(path: string, file: File) => request<T>('POST', path, file),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
};

// ---------------------------------------------------------------------------
// Tipos do contrato
// ---------------------------------------------------------------------------

export interface Me {
  user: { id: string; email: string; displayName: string };
  household: { id: string; name: string; baseCurrency: string; timezone: string; locale: string };
  role: string;
  /** Set by the server; it refuses every change regardless of what the screens show. */
  readOnly?: boolean;
  preferences?: Preferences;
  /** The language this person sees: their own choice, or the installation's (ADR-0064). */
  language: string;
}

export interface Preferences {
  country: string | null;
  language: string | null;
  currency: string | null;
  timezone: string | null;
  startPage: string | null;
  /** Menu modules the person hid. Presentation only: it never changes what the person may open. */
  hiddenModules?: string[];
  /** Theme chosen on the account (`auto`, `light`, `dark` or an installed id); null keeps the device's. */
  theme?: string | null;
}

// Investimentos (incremento 1: só cadastro; sem valores nem posições).
export type InvestmentAssetClass = 'TESOURO_DIRETO' | 'CDB' | 'LCI' | 'LCA' | 'ACAO' | 'FII' | 'ETF' | 'FUNDO' | 'OUTRO';

export interface InvestmentPortfolio {
  id: string;
  name: string;
  currency: string;
  status: 'ACTIVE' | 'ARCHIVED';
  holderPersonId?: string | null;
  institution: { id: string; name: string } | null;
}

export interface InvestmentAsset {
  id: string;
  assetClass: InvestmentAssetClass;
  code: string | null;
  name: string;
  currency: string;
  issuer: string | null;
  maturityDate: string | null;
  indexer: string | null;
  rateNote: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
}

export interface InstitutionOption {
  id: string;
  name: string;
  country: string;
}

export interface Account {
  id: string;
  name: string;
  kind: 'ASSET' | 'LIABILITY';
  type: string;
  currency: string;
  country: string | null;
  institutionName: string | null;
  holderPersonId?: string | null;
  openingBalance?: string;
  /** Com movimentos, o saldo inicial deixa de ser editável. */
  hasMovements?: boolean;
  /** Saldo de hoje (movimentos até hoje). String decimal. */
  currentBalance?: string;
  /** Saldo projetado, com movimentos futuros. String decimal. Nunca converter para number antes de formatar. */
  balance: string;
  status: 'ACTIVE' | 'ARCHIVED' | 'CLOSED';
  notes?: string | null;
  /** Version for optimistic concurrency control (ISO 8601 timestamp). */
  updatedAt?: string;
}

export interface Category {
  id: string;
  name: string;
  type: 'INCOME' | 'EXPENSE';
  parentId: string | null;
  path: string;
}

export interface Transaction {
  id: string;
  kind: string;
  status: string;
  description: string;
  date: string;
  merchant: string | null;
  category: { id: string; name: string; type: string } | null;
  accounts: Array<{ id: string; name: string; kind: string; amount: string }>;
  amount: string;
  currency: string;
  /** Cross-currency transfer: the amount the destination received, in its currency. */
  received?: { amount: string; currency: string } | null;
  reversalOfId?: string | null;
  /** Active refund links: received for this expense, or the identified part of this credit. */
  refundLinked: string;
  /** The result of an active pairing: undone by unpairing, never by cancelling. */
  paired?: boolean;
  /** There are refund links to look at, including undone ones. */
  refundHistory?: boolean;
  responsiblePersonId?: string | null;
  installment: { planId: string; sequence: number; total: number; planDescription: string; purchaseDate?: string } | null;
}

export interface CardSummary {
  id: string;
  name: string;
  lastFour: string | null;
  currency: string;
  holderPersonId?: string | null;
  institutionName: string | null;
  paymentAccount: { id: string; name: string } | null;
  creditLimit: string | null;
  currentDebt: string;
  /** The card account holds money in the holder's favour. */
  creditBalance: string;
  accountId: string;
  availableLimit: string | null;
  closingDay: number;
  dueDay: number;
  status: 'ACTIVE' | 'ARCHIVED' | 'CLOSED';
}

export interface Statement {
  id: string;
  periodStart: string;
  periodEnd: string;
  closingDate: string;
  dueDate: string;
  totalAmount: string;
  paidAmount: string;
  /** Credit balance received from earlier statements, the part used here and what moves on. */
  creditBroughtForward: string;
  creditApplied: string;
  creditCarriedForward: string;
  outstanding: string;
  currency: string;
  status: string;
}

export interface StatementFigures {
  total: string;
  outstanding: string;
  creditCarriedForward: string;
}

export interface UnassignedMovement {
  id: string;
  kind: 'EXPENSE' | 'INCOME';
  date: string;
  description: string;
  amount: string;
  currency: string;
  preview: {
    statementClosingDate: string;
    createsStatement: boolean;
    changes: Array<{ closingDate: string; before: StatementFigures; after: StatementFigures }>;
  };
}

export interface DashboardSummary {
  baseCurrency: string;
  locale: string;
  period: { from: string; to: string };
  balancesByCurrency: Record<string, string>;
  /** Meal benefit cards: restricted value, never part of balancesByCurrency. */
  benefitsByCurrency?: Record<string, string>;
  accounts: Account[];
  /**
   * The monthly report's figures: the main ones converted to the base currency, `byCurrency` in each
   * original currency (never added together), `unconverted` what has no rate and is outside them.
   */
  month: {
    income: string;
    expense: string;
    net: string;
    grossExpense: string;
    refunds: string;
    byCurrency: Array<{ currency: string; income: string; expense: string; grossExpense: string; refunds: string; net: string }>;
    unconverted: Array<{ currency: string; income: string; expense: string }>;
  };
  /** Last six months, oldest first: the same figures as `month`, for each of them. */
  monthlyTrend?: Array<{
    month: string;
    total: { currency: string; income: string; expense: string };
    unconverted: Array<{ currency: string; income: string; expense: string }>;
    byCurrency: Array<{ currency: string; income: string; expense: string }>;
  }>;
  /** Balance of the asset accounts at the end of each of the last six months; never summed across currencies. */
  balanceTrend?: Array<{
    month: string;
    byCurrency: Array<{ currency: string; balance: string }>;
  }>;
  upcoming: {
    items: Array<{
      kind: string;
      label: string;
      dueDate: string;
      amount: string | null;
      currency: string | null;
      /** Installment already inside a listed card statement: not added to the total. */
      includedInStatement?: boolean;
    }>;
    totalByCurrency: Record<string, string>;
    /** Commitments with no known figure: not in the totals. */
    withoutAmount?: number;
  };
  cards: Array<{
    id: string;
    name: string;
    currency: string;
    creditLimit: string | null;
    /** Everything the card still owes across its statements. */
    owed: string;
    /** The part of `owed` already past its due date. */
    overdue: string;
    overdueCount: number;
    currentStatement: {
      id: string;
      closingDate: string;
      dueDate: string;
      total: string;
      outstanding: string;
      creditApplied: string;
      status: string;
    } | null;
  }>;
  topCategories: Array<{ categoryId: string; name: string; currency: string; amount: string }>;
}

export interface InboxItem {
  id: string;
  kind: string;
  severity: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH';
  title: string;
  description: string | null;
  financialImpact: string | null;
  currency: string | null;
  status: string;
  /** Motivo escolhido pelo utilizador para uma divergência (issue #286). */
  answer: string | null;
  answeredAt: string | null;
  snoozedUntil: string | null;
  createdAt: string;
  subject: { type: string; id: string | null } | null;
  /** Um item sem evidência não deve existir. Ver secção 17 do estudo. */
  evidence: {
    explanation: string;
    detectedByRule: string | null;
    ruleVersion: number | null;
    expectedAmount: string | null;
    actualAmount: string | null;
    deltaAmount: string | null;
    deltaPercent: string | null;
    detail: unknown;
  } | null;
  /** Fornecedor, contrato, período, montantes e documentos de origem (issue #286). Nulo sem divergência. */
  context: InboxContext | null;
  /** Divergências do mesmo contrato e do mesmo tipo: uma pergunta para o grupo. Calculado no servidor. */
  group: { key: string; size: number } | null;
}

export interface InboxContext {
  provider: { id: string; name: string } | null;
  contract: { id: string; name: string } | null;
  period: { start: string; end: string } | null;
  amounts: {
    currency: string | null;
    expected: string | null;
    billed: string | null;
    debited: string | null;
    difference: string | null;
  };
  documents: Array<{ id: string; label: string; source: 'BILL' | 'TRANSACTION'; sourceId: string }>;
  bill: { id: string } | null;
  transaction: { id: string } | null;
}

export interface InboxCounts {
  open: number;
  high: number;
}

export interface ColumnMapping {
  date: string;
  description: string;
  amount?: string;
  debit?: string;
  credit?: string;
  currency?: string;
  externalId?: string;
  dateFormat?: 'ISO' | 'DMY' | 'MDY';
  decimalSeparator?: ',' | '.';
}

export interface PreviewRecord {
  id: string;
  lineNumber: number;
  date: string | null;
  amount: string | null;
  currency: string | null;
  description: string | null;
  externalId: string | null;
  verdict: 'EXACT' | 'PROBABLE' | 'NEW';
  /** The server decides whether a bank line needs a declaration before it books (declaration-rule.ts). */
  declarationRequired: boolean;
  duplicateReason: Reason | null;
  duplicateOfId: string | null;
  errors: Reason[];
  suggestedCategoryId: string | null;
  suggestedCategoryName: string | null;
  /** A bank line already recorded as a card payment; `linkTo` is the payment it can stand for. */
  recordedCardPayment?: { linkTo: string } | null;
  /** A manual movement already recorded that the line may be linked to. A suggestion: never applied alone. */
  linkCandidate?: {
    transactionId: string;
    daysApart: number;
    ambiguous: boolean;
    movement: { date: string; description: string; amount: string; currency: string };
  } | null;
  /** Positive lines of a credit card: the person says what each one is. */
  cardCredit?: {
    /** A card credit that repeats needs a declaration only when chosen as a refund. */
    refundDeclarationRequired: boolean;
    suggestion: { kind: 'REFUND' | 'PAYMENT'; reason: Reason } | null;
    existingPayment: { transactionId: string; daysApart: number; ambiguous: boolean } | null;
  } | null;
}

export interface ImportPreview {
  batchId: string;
  headers: string[];
  warnings: Reason[];
  /** Bank layout recognised by the server (Banco do Brasil, Bradesco), if any. */
  detectedBank?: { code: string; label: string } | null;
  records: PreviewRecord[];
  summary: {
    total: number;
    exactDuplicates: number;
    probableDuplicates: number;
    withErrors: number;
    importable: number;
  };
}

export interface ImportBatchSummary {
  id: string;
  account: string | null;
  format: string;
  adapter: string;
  status: string;
  totalRecords: number;
  duplicateRecords: number;
  importedRecords: number;
  createdAt: string;
  confirmedAt: string | null;
}

/** One page of the history of imports (DE-12). */
export interface ImportBatchPage {
  items: ImportBatchSummary[];
  nextCursor: string | null;
}

export type BudgetLevel = 'OK' | 'NEAR' | 'OVER';

export interface BudgetLineStatus {
  categoryId: string;
  categoryName: string;
  planned: string;
  /** Net: grossSpent − refunded. */
  spent: string;
  grossSpent: string;
  refunded: string;
  available: string;
  committed: string;
  availableAfterCommitted: string;
  usedPercent: string;
  status: BudgetLevel;
}

export interface BudgetCurrencyStatus {
  currency: string;
  lines: BudgetLineStatus[];
  totals: {
    planned: string;
    spent: string;
    available: string;
    committed: string;
    usedPercent: string;
    status: BudgetLevel;
    unbudgetedSpend: string;
    totalSpent: string;
    totalGross: string;
    totalRefunded: string;
  };
}

export interface BudgetStatus {
  exists: boolean;
  period: { from: string; to: string };
  currencies: string[];
  byCurrency: BudgetCurrencyStatus[];
}

/** `total` is net: gross − refunds. */
export interface CategoryTotal {
  categoryId: string;
  name: string;
  total: string;
  gross: string;
  refunds: string;
}

export interface CurrencyReport {
  currency: string;
  income: string;
  /** Net expenses. */
  expenses: string;
  grossExpenses: string;
  net: string;
  refunds: string;
  expensesByCategory: CategoryTotal[];
}

export interface BalanceReport {
  baseCurrency: string;
  byCurrency: { currency: string; balance: string }[];
  accounts: { accountId: string; name: string; currency: string; balance: string }[];
  unconvertedCount: number;
  /** Meal benefit cards, left out of byCurrency and netWorth. */
  benefits?: { byCurrency: { currency: string; balance: string }[] };
  transferCandidateCount: number;
}

export interface ReportingRate {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  referenceDate: string;
  source: string;
  note: string | null;
  createdAt: string;
}

export interface RateUsage {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  referenceDate: string;
  source: string;
  movements: number;
}

export interface MonthlyReport {
  baseCurrency: string;
  ratesUsed: RateUsage[];
  conversionPolicy: string;
  byCurrency: CurrencyReport[];
  unconverted: { currency: string; income: string; expenses: string }[];
  income: string;
  expenses: string;
  grossExpenses: string;
  net: string;
  expensesByCategory: CategoryTotal[];
  expensesByPerson: { personId: string | null; total: string }[];
  refunds: string;
  dailyFlow: { date: string; income: string; expenses: string; cumulativeNet: string }[];
  unconvertedCount: number;
}

export interface CategorizationRule {
  id: string;
  name: string;
  matchType: 'CONTAINS' | 'STARTS_WITH' | 'EQUALS';
  pattern: string;
  priority: number;
  isActive: boolean;
  version: number;
  category: { id: string; path: string };
}

export interface RuleProposal {
  proposal: {
    matchType: 'STARTS_WITH';
    pattern: string;
    categoryId: string;
    similarCount: number;
    /** True when `similarCount` only counts the most recent movements (a floor). */
    truncated: boolean;
    conflictsWith: { id: string; name: string } | null;
  } | null;
}

export interface PairSide {
  transactionId: string;
  accountId: string;
  accountName: string;
  date: string;
  amount: string;
  currency: string;
  description: string;
}

export interface TransferCandidates {
  /** The period analysed: the one chosen, or the last 60 days by default. */
  period: { from: string; to: string };
  /** True when the period or its edges had more movements than `limit`: the candidates listed are partial. */
  truncated: boolean;
  /** Set only when `truncated`: says that the analysis is partial and pairs may be missing. */
  analysisNote: string | null;
  limit: number;
  /** Pairs with one leg inside the period and one outside it (not listed here). Null when truncated. */
  boundaryPairs: number | null;
  candidates: Array<{
    debit: PairSide;
    credit: PairSide;
    crossCurrency: boolean;
    impliedRate: string | null;
    ambiguous: boolean;
    /** Set when the money arrives on a credit card: the pair pays a statement. */
    cardPayment?: {
      cardId: string;
      cardName: string;
      statements: Array<{ id: string; closingDate: string; dueDate: string; outstanding: string }>;
      suggestedStatementId: string | null;
    } | null;
  }>;
  crossCurrencyNote: string;
}

export interface CurrencyAnnual {
  currency: string;
  income: string;
  expenses: string;
  net: string;
  grossExpenses: string;
  refunds: string;
  months: { month: number; income: string; expenses: string; grossExpenses: string; refunds: string; net: string }[];
  expensesByCategory: CategoryTotal[];
  previousYear: { income: string; expenses: string; net: string } | null;
}

export interface AnnualReport {
  baseCurrency: string;
  year: number;
  byCurrency: CurrencyAnnual[];
  unconverted: { currency: string; income: string; expenses: string }[];
  ratesUsed: RateUsage[];
  conversionPolicy: string;
  income: string;
  expenses: string;
  grossExpenses: string;
  refunds: string;
  net: string;
  unconvertedCount: number;
  expensesByCategory: CategoryTotal[];
}

// ---------------------------------------------------------------------------
// Backup e restauração (Configurações)
// ---------------------------------------------------------------------------

export interface BackupSchedule {
  kind: 'off' | 'daily' | 'weekly';
  hour: number;
  minute: number;
  /** 0 = domingo … 6 = sábado */
  weekday: number;
}

export interface BackupDestination {
  id: string;
  ok: boolean;
  problem: string | null;
  freeBytes: number | null;
  totalBytes: number | null;
}

export type BackupJobStatus = 'running' | 'succeeded' | 'failed' | 'interrupted' | 'skipped' | 'needs_attention';

export interface BackupJob {
  id: string;
  kind: 'backup' | 'verify' | 'rehearse' | 'restore';
  trigger: 'manual' | 'schedule';
  status: BackupJobStatus;
  phase: string | null;
  startedAt: string;
  finishedAt: string | null;
  destinationId: string;
  backupName: string | null;
  sizeBytes: number | null;
  error: string | null;
  log?: string;
}

export interface BackupStatus {
  config: { destinationId: string; schedule: BackupSchedule; retention: { keepLast: number }; nextRun: string | null };
  destinations: BackupDestination[];
  running: BackupJob | null;
  maintenance: { since: string; phase: string; jobId: string } | null;
  timezone: string;
  appVersion: string;
}

export interface BackupSet {
  name: string;
  kind: 'scheduled-or-manual' | 'prerestore';
  createdAt: string;
  sizeBytes: number;
  complete: boolean;
  /** Originals missing or altered when a safety backup was made; above zero it cannot be restored. */
  originalsDamaged: number;
  appVersion: string | null;
  legacy: boolean;
  schemaLatest: string | null;
  retentionCandidate: boolean;
  lastVerify: { at: string | null; ok: boolean } | null;
}

export interface MaintenanceInfo {
  active: boolean;
  since?: string;
  phase?: string;
}

// ---------------------------------------------------------------------------
// Recorrências e contas de serviços
// ---------------------------------------------------------------------------

export type RecurringFrequency = 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY' | 'BIMONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL';

export interface RecurringCharge {
  id: string;
  dueDate: string;
  expectedAmount: string | null;
  status: 'EXPECTED' | 'MISSING' | 'MATCHED' | 'DISMISSED';
  /** Due before the household's today and still not matched; decided by the server. */
  overdue?: boolean;
}

export interface RecurringRule {
  contractId?: string | null;
  responsiblePersonId?: string | null;
  id: string;
  name: string;
  expectedAmount: string | null;
  isVariable: boolean;
  currency: string;
  frequency: RecurringFrequency;
  dayOfMonth: number | null;
  categoryId: string | null;
  accountId: string | null;
  startDate: string;
  /** Last day a charge may fall on; null = open-ended. */
  endDate?: string | null;
  /** How a rule that ends mid-cycle is paid: at the start (ADVANCE) or at the end (ARREARS). */
  billingTiming?: 'ADVANCE' | 'ARREARS';
  toleranceDays: number;
  variancePercent: string;
  isActive: boolean;
  category: string | null;
  account: string | null;
  nextCharges: RecurringCharge[];
  /** Discarded charges: history that stays. The list is paged: GET /finance/recurring/:id/dismissed-charges. */
  dismissedCount: number;
}

export interface Provider {
  id: string;
  name: string;
  serviceType: string | null;
  country: string | null;
}

export interface BillHistoryItem {
  id: string;
  periodStart: string;
  periodEnd: string;
  totalAmount: string;
  currency: string;
  consumption: string | null;
  consumptionUnit: string | null;
  averageUnitPrice: string | null;
  lineCount: number;
  /** Registered by mistake: kept in the list, counted nowhere. */
  voided?: boolean;
  /** Money returned on this bill: still to explain, or already decided. */
  pendingSettlement?: string;
  hasSettlement?: boolean;
}

/** One bill as it was typed, to correct it. */
export interface BillDetail {
  id: string;
  contractId: string | null;
  billNumber: string | null;
  periodStart: string;
  periodEnd: string;
  issueDate: string;
  dueDate: string;
  totalAmount: string;
  currency: string;
  previousReading: string | null;
  currentReading: string | null;
  consumption: string | null;
  consumptionUnit: string | null;
  readingKind: 'ACTUAL' | 'ESTIMATED' | null;
  voided: boolean;
  lines: Array<{ lineType: string; amount: string }>;
}

/** Histórico de consumo normalizado por dia (issue #285). Valores como strings da API. */
export interface ConsumptionBill {
  id: string;
  periodStart: string;
  periodEnd: string;
  periodDays: number;
  currency: string;
  unit: string | null;
  readingKind: 'ACTUAL' | 'ESTIMATED' | null;
  totalAmount: string;
  consumption: string | null;
  dailyConsumption: string | null;
  dailyAmount: string;
  taxAmount: string | null;
  consumptionCharge: string | null;
  unitPriceNet: string | null;
}

export interface ConsumptionYear {
  year: number;
  unit: string | null;
  bills: number;
  coveredDays: number;
  consumption: string | null;
  amount: string;
  actualBills: number;
  estimatedBills: number;
  unknownBills: number;
}

export interface ConsumptionComparison {
  fromBillId: string;
  toBillId: string;
  unit: string | null;
  dailyChangePercent: string | null;
  conclusive: boolean;
  reason: string | null;
}

export interface ConsumptionSeries {
  truncated: boolean;
  bills: ConsumptionBill[];
  years: ConsumptionYear[];
  comparisons: ConsumptionComparison[];
}

export interface BillSettlementDetail {
  billId: string;
  currency: string;
  billTotal: string;
  reduced: string;
  reopened: string;
  pending: string;
  billed: string;
  paid: string;
  outstanding: string;
  adjustments: Array<{
    id: string;
    kind: 'REDUCTION' | 'REOPENED';
    amount: string;
    note: string | null;
    createdAt: string;
    revokedAt: string | null;
    revokeReason: string | null;
  }>;
}

export interface BillVariance {
  totalDelta: string;
  totalDeltaPercent: string;
  consumptionDelta: string | null;
  consumptionDeltaPercent: string | null;
  consumptionEffect: string | null;
  priceEffect: string | null;
  taxEffect: string | null;
  unexplained: string | null;
  narrative: string;
  limitations: string[];
  current: {
    id: string;
    periodStart: string;
    periodEnd: string;
    totalAmount: string;
    currency: string;
    consumption: string | null;
    consumptionUnit: string | null;
  } | null;
  previous: {
    id: string;
    periodStart: string;
    periodEnd: string;
    totalAmount: string;
    currency: string;
    consumption: string | null;
    consumptionUnit: string | null;
  } | null;
}

export interface InstanceInfo {
  registrationOpen: boolean;
  /** Administrador da INSTÂNCIA (distinto dos papéis de household). */
  isInstanceAdmin: boolean;
  /** Idioma da instalação e os que pode ter (ADR-0048). */
  language: string;
  supportedLanguages: readonly string[];
}

/** An application of this release and its state on the instance (ADR-0060). */
export interface AppInfo {
  key: string;
  status: 'available' | 'active' | 'disabled';
  dependsOn: readonly string[];
}

export interface AppRegistry {
  apps: AppInfo[];
  /** Whether this user may install and switch applications off. The server decides. */
  canManage: boolean;
}
