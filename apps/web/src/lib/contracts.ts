import i18next from '../i18n';
import { catalogRecord } from './catalog-record';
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
  /** Whole months the stored end closes from the start date (computed by the API); null when it closes none. */
  lockInMonths: number | null;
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

const AUDIT_BADGES: Record<AuditResult['status'], string> = {
  CONFORMANT: 'badge--positive',
  DIVERGENT: 'badge--negative',
  PARTIALLY_PAID: 'badge--warning',
  PAYMENT_NOT_FOUND: 'badge--warning',
  NOT_COMPARABLE: 'badge--neutral',
  SETTLEMENT_PENDING: 'badge--warning',
};

export const AUDIT_STATUS: Record<AuditResult['status'], { label: string; badge: string }> = catalogRecord(
  Object.keys(AUDIT_BADGES) as AuditResult['status'][],
  (status) => ({ label: i18next.t(`contracts.audit.${status}`, { ns: 'labels' }), badge: AUDIT_BADGES[status] }),
);

const FREQUENCY_KEYS = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'] as const;

export const FREQUENCY_LABELS: Record<string, string> = catalogRecord(FREQUENCY_KEYS, (frequency) =>
  i18next.t(`contracts.frequency.${frequency}`, { ns: 'labels' }),
);

/** `2026-12-10` is within `days` days from `today` (both ISO dates). */
export function endsWithin(date: string, today: string, days: number): boolean {
  const diff = (Date.parse(date) - Date.parse(today)) / 86_400_000;
  return diff >= 0 && diff <= days;
}

/** Drops the API's trailing zeros so a stored value can be edited: "39.900000" → "39.90". */
export const editable = (amount: string | null): string => amount?.replace(/(\.\d\d)0+$/, '$1') ?? '';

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
