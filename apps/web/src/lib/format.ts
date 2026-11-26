/**
 * Formatação.
 *
 * A persistência NUNCA depende destas strings. O valor viaja como decimal em
 * string e só aqui, no último momento, se torna texto para um humano ler.
 *
 * `Number(value)` aparece apenas nesta camada — é a única fronteira onde é
 * seguro, porque o resultado não volta a ser usado em cálculo.
 */

const MINOR_UNITS: Record<string, number> = {
  JPY: 0,
  KRW: 0,
  CLP: 0,
  ISK: 0,
  VND: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
};

export function formatMoney(amount: string, currency: string, locale = 'pt-PT'): string {
  const digits = MINOR_UNITS[currency] ?? 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(amount));
}

export function formatDate(iso: string, locale = 'pt-PT'): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatDateShort(iso: string, locale = 'pt-PT'): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

export function isNegative(amount: string): boolean {
  return amount.trim().startsWith('-');
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Rótulos legíveis para os tipos de transação. */
export const KIND_LABELS: Record<string, string> = {
  EXPENSE: 'Despesa',
  INCOME: 'Receita',
  TRANSFER: 'Transferência',
  CARD_PAYMENT: 'Pagamento de fatura',
  ADJUSTMENT: 'Acerto',
  OPENING_BALANCE: 'Saldo inicial',
  BENEFIT_LOAD: 'Carregamento',
};

export const STATEMENT_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Em aberto',
  CLOSED: 'Fechada',
  PAID: 'Paga',
  PARTIALLY_PAID: 'Parcialmente paga',
  OVERDUE: 'Vencida',
};

/**
 * Valor digitado pelo utilizador → decimal da API. Aceita vírgula ou ponto
 * («12,50» e «12.50»); a API só aceita ponto. Não valida: a API valida.
 */
export const dec = (value: string): string => value.trim().replace(',', '.');
