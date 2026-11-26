/** Contracts of the refund API (ADR-0019). All figures come computed by the server. */

export interface RefundLinkRow {
  id: string;
  amount: string;
  currency: string;
  active: boolean;
  note: string | null;
  createdAt: string;
  unlinkedAt: string | null;
  unlinkReason: string | null;
  /** The other side: the credit for an expense, the expense for a credit. */
  other: { id: string; date: string; description: string };
  /** An older link where the money arrived before the purchase. */
  beforePurchase?: boolean;
}

interface RefundDetailBase {
  transactionId: string;
  date: string;
  description: string;
  currency: string;
  links: RefundLinkRow[];
}

export type RefundDetail =
  | (RefundDetailBase & { role: 'CREDIT'; linkable: boolean; received: string; linked: string; unidentified: string })
  | (RefundDetailBase & { role: 'EXPENSE'; gross: string; reversed: string; refunded: string; net: string });

export interface RefundCandidate {
  transactionId: string;
  date: string;
  description: string;
  merchant: string | null;
  currency: string;
  gross: string;
  eligible: string;
  reasons: string[];
  installment: { planId: string; sequence: number; total: number } | null;
}

export interface RefundCandidates {
  items: RefundCandidate[];
  truncated: boolean;
}

/** An API amount as the text of an input: "100.000000" → "100.00". Text only. */
export function inputAmount(value: string): string {
  const [whole = '', fraction = ''] = value.split('.');
  return `${whole}.${fraction.replace(/0+$/, '').padEnd(2, '0')}`;
}

/** True for any amount string other than zero. */
export const hasValue = (value: string | undefined): boolean => value !== undefined && /[1-9]/.test(value);
