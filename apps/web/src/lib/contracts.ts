/** Contract of /contracts, /providers and the three-level audit. Amounts are decimal strings. */

export interface ProviderFull {
  id: string;
  name: string;
  serviceType: string | null;
  country: string | null;
  notes: string | null;
  isActive: boolean;
  contractCount: number;
  billCount: number;
}

export interface ContractItem {
  id: string;
  name: string;
  provider: { id: string; name: string; serviceType: string | null };
  category: { id: string; name: string } | null;
  holderPersonId?: string | null;
  responsiblePersonId?: string | null;
  priceType: 'FIXED' | 'VARIABLE';
  customerRef: string | null;
  contractedAmount: string | null;
  discountAmount: string | null;
  toleranceAmount: string;
  expectedToday: string | null;
  currency: string;
  frequency: string;
  startDate: string;
  endDate: string | null;
  lockInUntil: string | null;
  documentUrl: string | null;
  noticePeriodDays: number | null;
  autoRenew: boolean;
  promoEndsOn: string | null;
  isActive: boolean;
  billCount: number;
  /** Price terms by the date they apply; superseded ones were corrected. */
  priceHistory?: Array<{
    effectiveFrom: string;
    priceType: 'FIXED' | 'VARIABLE';
    contractedAmount: string | null;
    discountAmount: string | null;
    discountEndsOn: string | null;
    toleranceAmount: string;
    superseded: boolean;
  }>;
}

export interface ContractBill {
  id: string;
  billNumber: string | null;
  periodStart: string;
  periodEnd: string;
  dueDate: string;
  totalAmount: string;
  currency: string;
}

export interface AuditResult {
  currency: string;
  contracted: string | null;
  billed: string | null;
  debited: string | null;
  status: 'CONFORMANT' | 'DIVERGENT' | 'PARTIALLY_PAID' | 'PAYMENT_NOT_FOUND' | 'NOT_COMPARABLE' | 'SETTLEMENT_PENDING';
  findings: Array<{ type: string; title: string; explanation: string; delta: string }>;
  notes: string[];
  payments: Array<{
    transactionId: string;
    date: string;
    description: string;
    /** What of the debit pays this bill. */
    amount: string;
    debitTotal?: string;
    accounts: string[];
  }>;
  alerts: { created: number; reopened: number; closed: number } | null;
}

export const AUDIT_STATUS: Record<AuditResult['status'], { label: string; badge: string }> = {
  CONFORMANT: { label: 'Conforme', badge: 'badge--positive' },
  DIVERGENT: { label: 'Divergente', badge: 'badge--negative' },
  PARTIALLY_PAID: { label: 'Pago em parte', badge: 'badge--warning' },
  PAYMENT_NOT_FOUND: { label: 'Débito não localizado', badge: 'badge--warning' },
  NOT_COMPARABLE: { label: 'Sem base de comparação', badge: 'badge--neutral' },
  SETTLEMENT_PENDING: { label: 'Regularização pendente', badge: 'badge--warning' },
};

export const FREQUENCY_LABELS: Record<string, string> = {
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quinzenal',
  MONTHLY: 'Mensal',
  BIMONTHLY: 'Bimestral',
  QUARTERLY: 'Trimestral',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
};

/** `2026-12-10` is within `days` days from `today` (both ISO dates). */
export function endsWithin(date: string, today: string, days: number): boolean {
  const diff = (Date.parse(date) - Date.parse(today)) / 86_400_000;
  return diff >= 0 && diff <= days;
}

/** Drops the API's trailing zeros so a stored value can be edited: "39.900000" → "39.90". */
export const editable = (amount: string | null): string => amount?.replace(/(\.\d\d)0+$/, '$1') ?? '';

/**
 * Last day of a lock-in of `months` months from `startIso` (YYYY-MM-DD): the day
 * before the same day `months` later, clamped to the month end. Start 1 Jan + 12
 * months ends 31 Dec. Calendar arithmetic only, so no time zone can move it.
 */
export function lockInEndFromDuration(startIso: string, months: number): string {
  const [year, month, day] = startIso.split('-').map(Number) as [number, number, number];
  const monthIndex = month - 1 + months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = monthIndex % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(targetYear, targetMonth, Math.min(day, lastDay)));
  end.setUTCDate(end.getUTCDate() - 1);
  return end.toISOString().slice(0, 10);
}

/** Only http and https links are offered as «Abrir contrato». Anything else is not a link. */
export function isWebLink(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
