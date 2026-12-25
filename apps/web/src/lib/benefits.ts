/** Contract of /benefit-cards. Amounts are decimal strings, never numbers. */

export const MEAL_BENEFIT = 'MEAL_BENEFIT';

export interface BenefitCard {
  id: string;
  name: string;
  currency: string;
  country: string | null;
  issuerName: string | null;
  lastFour: string | null;
  holderPersonId: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  notes: string | null;
  openingBalance: string;
  hasMovements: boolean;
  balance: string;
  expectedTopUp: { amount: string; day: number | null } | null;
  month: { topUps: string; spent: string; topUpDifference: string | null };
  /** Balance split by the validity the user registered on its loads (issue #287). */
  validity: BenefitValidity;
  /** Days before a validity end that asks for attention. */
  validityAlertDays: number;
}

export interface BenefitValidity {
  withoutValidity: string;
  scheduled: Array<{ validUntil: string; amount: string }>;
  expiringSoon: Array<{ validUntil: string; amount: string }>;
  expired: string;
  alert: boolean;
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

/** An account that may pay the rest of a mixed purchase. */
export interface PaymentAccount {
  id: string;
  name: string;
}

/** What a purchase would leave on the card, worked out by the API before it is recorded. */
export interface PurchasePreview {
  cardAmount: string;
  balance: string;
  balanceAfter: string;
  overdraws: boolean;
}

/** A bank movement that could be the source of a top-up (issue #288). Only a suggestion. */
export interface TopUpSuggestion {
  transactionId: string;
  kind: 'SAME_LOAD_AS_TRANSFER' | 'POSSIBLE_BANK_SOURCE';
  daysApart: number;
  date: string | null;
  description: string | null;
  decision: 'CONFIRMED' | 'REJECTED' | null;
}

/** One page of a card's movements, newest first (`nextCursor` is null on the last page). */
export interface BenefitMovementPage {
  movements: BenefitMovement[];
  nextCursor: string | null;
}

export interface TopUpMatchesData {
  cardId: string;
  currency: string;
  matches: Array<{
    topUpId: string;
    topUp: { date: string; amount: string; currency: string } | null;
    suggestions: TopUpSuggestion[];
  }>;
}

/**
 * Idempotency key for one filled-in form: a double click or a retry after a
 * network error cannot record the movement twice. `getRandomValues` (unlike
 * `randomUUID`) also works over plain HTTP on the home network.
 */
export function newIdempotencyKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface BenefitReportData {
  period: { from: string; to: string };
  cards: Array<{
    id: string;
    name: string;
    currency: string;
    openingBalance: string;
    topUps: string;
    otherIn: string;
    purchases: string;
    reversals: string;
    closingBalance: string;
  }>;
  topUps: Array<{ transactionId: string; cardName: string; date: string; amount: string; currency: string; description: string }>;
  byCategory: Array<{ categoryId: string; name: string; currency: string; amount: string }>;
  spendingPower: Array<{ currency: string; money: string; benefits: string; total: string }>;
}
