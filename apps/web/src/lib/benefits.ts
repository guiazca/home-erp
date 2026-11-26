/** Contract of /benefit-cards. Amounts are decimal strings, never numbers. */

export const MEAL_BENEFIT = 'MEAL_BENEFIT';

export interface BenefitCard {
  id: string;
  name: string;
  currency: string;
  country: string | null;
  issuerName: string | null;
  lastFour: string | null;
  ownerMembershipId: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  notes: string | null;
  openingBalance: string;
  hasMovements: boolean;
  balance: string;
  expectedTopUp: { amount: string; day: number | null } | null;
  month: { topUps: string; spent: string; topUpDifference: string | null };
}

export interface BenefitOverview {
  period: { from: string; to: string };
  cards: BenefitCard[];
  totalsByCurrency: Array<{ currency: string; balance: string }>;
  monthByCategory: Array<{ categoryId: string; name: string; currency: string; amount: string }>;
}

export interface BenefitMovement {
  transactionId: string;
  date: string;
  kind: string;
  status: string;
  description: string;
  category: string | null;
  amount: string;
  balanceAfter: string | null;
  reversalOfId: string | null;
  reversibleAmount: string;
  otherPayments: Array<{ accountName: string; amount: string }>;
}

/**
 * Idempotency key for one filled-in form: a double click or a retry after a
 * network error cannot record the movement twice. `getRandomValues` (unlike
 * `randomUUID`) also works over plain HTTP on the home network.
 */
export function newIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
