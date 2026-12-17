/**
 * What each tool returns to the AI client. Data minimisation: every tool sends an
 * explicit allow-list of fields, so a field added to the API later stays out of
 * the conversation until someone decides it may go there.
 *
 * Shapes come from the API presenters (accounts, categories, transactions, cards,
 * contracts). An unexpected shape is refused, never guessed.
 */
import { ErpUnavailableError } from './erp-client';

type Obj = Record<string, unknown>;

function asObject(value: unknown): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ErpUnavailableError('forma inesperada');
  }
  return value as Obj;
}

function asArray(value: unknown): Obj[] {
  if (!Array.isArray(value)) throw new ErpUnavailableError('forma inesperada');
  return value.map(asObject);
}

/** Copies only the keys listed; a missing key is simply absent, never invented. */
function pick(source: Obj, keys: readonly string[]): Obj {
  const out: Obj = {};
  for (const key of keys) if (key in source) out[key] = source[key];
  return out;
}

function pickNested(value: unknown, keys: readonly string[]): Obj | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? pick(value as Obj, keys) : null;
}

const ACCOUNT_FIELDS = ['id', 'name', 'type', 'currency', 'institutionName', 'balance'] as const;

export function projectAccounts(raw: unknown): Obj[] {
  return asArray(raw).map((a) => pick(a, ACCOUNT_FIELDS));
}

export function projectCategories(raw: unknown): Obj[] {
  return asArray(raw).map((c) => pick(c, ['id', 'name', 'type', 'parentName']));
}

function projectMovement(t: Obj): Obj {
  return {
    ...pick(t, ['id', 'kind', 'status', 'description', 'date', 'merchant', 'amount', 'currency']),
    category: pickNested(t.category, ['id', 'name', 'type']),
    accounts: Array.isArray(t.accounts) ? asArray(t.accounts).map((a) => pick(a, ['id', 'name', 'kind', 'amount'])) : [],
  };
}

export function projectMovements(raw: unknown): { items: Obj[]; nextCursor: string | null } {
  const page = asObject(raw);
  return {
    items: asArray(page.items).map(projectMovement),
    nextCursor: typeof page.nextCursor === 'string' ? page.nextCursor : null,
  };
}

const CARD_FIELDS = [
  'id',
  'name',
  'currency',
  'institutionName',
  'creditLimit',
  'currentDebt',
  'availableLimit',
  'closingDay',
] as const;

export function projectCards(raw: unknown): Obj[] {
  return asArray(raw).map((c) => pick(c, CARD_FIELDS));
}

const STATEMENT_FIELDS = [
  'id',
  'periodStart',
  'periodEnd',
  'closingDate',
  'dueDate',
  'totalAmount',
  'paidAmount',
  'creditBroughtForward',
  'creditApplied',
  'creditCarriedForward',
  'outstanding',
  'currency',
  'status',
] as const;

export function projectStatements(raw: unknown): Obj[] {
  return asArray(raw).map((s) => pick(s, STATEMENT_FIELDS));
}

export function projectContracts(raw: unknown): Obj[] {
  return asArray(raw).map((c) => ({
    ...pick(c, ['id', 'name', 'isActive', 'priceType', 'expectedToday', 'billCount']),
    provider: pickNested(c.provider, ['id', 'name', 'serviceType']),
    category: pickNested(c.category, ['id', 'name']),
  }));
}

/**
 * Budget status is an aggregate of the household's own categories, with no person
 * in it, so the API object goes through as it is. Only the shape is checked.
 */
export function projectBudgetStatus(raw: unknown): Obj {
  return asObject(raw);
}

/** Totals per currency: an object of amounts, no person in it. */
export function projectTotals(raw: unknown): Obj {
  return asObject(raw);
}

/** Calendário: eventos do intervalo com a lista mínima de campos (sem pessoa, sem ligações internas). */
export function projectCalendar(raw: unknown): Obj {
  const o = asObject(raw);
  return {
    ...pick(o, ['from', 'to', 'today', 'timezone', 'totalsByCurrency']),
    events: asArray(o.events ?? []).map((e) =>
      pick(e, ['id', 'source', 'date', 'title', 'detail', 'status', 'direction', 'amount', 'outstanding', 'currency', 'countsInTotal']),
    ),
  };
}

/** Regras recorrentes (vencimentos previstos): o nome, o valor esperado e as próximas cobranças. */
export function projectRecurring(raw: unknown): Obj[] {
  return asArray(raw).map((r) => ({
    ...pick(r, ['id', 'name', 'expectedAmount', 'isVariable', 'currency', 'frequency', 'dayOfMonth', 'isActive', 'category', 'account', 'dismissedCount']),
    nextCharges: asArray(r.nextCharges ?? []).map((c) => pick(c, ['id', 'dueDate', 'expectedAmount', 'status'])),
  }));
}

/** Carteiras de investimento. O titular (pessoa) não vai para a conversa. */
export function projectPortfolios(raw: unknown): Obj[] {
  return asArray(raw).map((p) => ({
    ...pick(p, ['id', 'name', 'currency', 'status']),
    institution: pickNested(p.institution, ['id', 'name']),
  }));
}

/** Ativos de investimento. */
export function projectAssets(raw: unknown): Obj[] {
  return asArray(raw).map((a) =>
    pick(a, ['id', 'assetClass', 'code', 'name', 'currency', 'issuer', 'maturityDate', 'indexer', 'rateNote', 'status']),
  );
}

/** What the API answers for a submitted QR: the id, the state and the reader's warnings. No raw text. */
export function projectInboxReceipt(raw: unknown): Obj {
  const r = asObject(raw);
  return pick(r, ['id', 'status', 'duplicate', 'warnings']);
}
