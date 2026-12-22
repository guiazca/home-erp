import { textOrCode } from '../http/error-catalog';
import { add, moneyText, toDecimal, toMoneyString, type MoneyInput } from '../shared/money';

/**
 * Contract × bill × bank (study §14). Pure and deterministic: no AI, every
 * finding carries the figures that justify it, and nothing here changes a record.
 *
 * Price rule: `contractedAmount` is the price per period before discount. The
 * discount applies until `discountEndsOn` inclusive (no end date = always).
 */

export const AUDIT_RULE = 'contract-three-level-audit';
export const AUDIT_RULE_VERSION = 1;

export interface ContractTerms {
  priceType: 'FIXED' | 'VARIABLE';
  currency: string;
  contractedAmount: string | null;
  discountAmount: string | null;
  /** yyyy-mm-dd */
  discountEndsOn: string | null;
  /** Absolute difference, in the contract currency, that is not worth an alert. */
  toleranceAmount: string;
  startDate: string;
  endDate: string | null;
}

export interface ExpectedPrice {
  amount: string | null;
  discountApplied: string | null;
  /** Why there is no figure, or what changed it. */
  note: string | null;
}

export function expectedPrice(terms: ContractTerms, date: string): ExpectedPrice {
  const none = (note: string) => ({ amount: null, discountApplied: null, note });
  if (terms.priceType === 'VARIABLE') {
    return none(textOrCode('CONTRACT_AUDIT_VARIABLE_VALUE'));
  }
  if (!terms.contractedAmount) return none(textOrCode('CONTRACT_AUDIT_NO_AMOUNT'));
  if (date < terms.startDate || (terms.endDate && date > terms.endDate)) {
    return none(textOrCode('CONTRACT_AUDIT_OUT_OF_TERM', { date }));
  }
  const full = toDecimal(terms.contractedAmount);
  if (!terms.discountAmount) return { amount: toMoneyString(full), discountApplied: null, note: null };
  if (terms.discountEndsOn && date > terms.discountEndsOn) {
    return {
      amount: toMoneyString(full),
      discountApplied: null,
      note: textOrCode('CONTRACT_AUDIT_DISCOUNT_ENDED', {
        discount: money(terms.discountAmount, terms.currency),
        endsOn: terms.discountEndsOn,
        amount: money(toMoneyString(full), terms.currency),
      }),
    };
  }
  return {
    amount: toMoneyString(full.minus(terms.discountAmount)),
    discountApplied: toMoneyString(terms.discountAmount),
    note: null,
  };
}

export type FindingType = 'CONTRACT_MISMATCH' | 'DISCOUNT_DISAPPEARED' | 'PAYMENT_MISMATCH' | 'SETTLEMENT_PENDING';
export type AuditStatus =
  | 'CONFORMANT' | 'DIVERGENT' | 'PARTIALLY_PAID' | 'PAYMENT_NOT_FOUND' | 'NOT_COMPARABLE' | 'SETTLEMENT_PENDING';

export interface Finding {
  type: FindingType;
  severity: 'LOW' | 'HIGH';
  /** The two figures compared: `expected` is the reference. */
  expected: string;
  actual: string;
  delta: string;
  title: string;
  explanation: string;
}

export interface AuditResult {
  currency: string;
  /** Level 1, 2 and 3. null = there is no figure at that level. */
  contracted: string | null;
  billed: string | null;
  debited: string | null;
  toleranceAmount: string;
  status: AuditStatus;
  findings: Finding[];
  notes: string[];
}

/** Montante para a nota ao utilizador: vírgula e casas da moeda (ver moneyText). */
const money = (value: MoneyInput, currency: string) => moneyText(value, currency);

export function auditThreeLevels(input: {
  terms: ContractTerms | null;
  /** Date the price is evaluated at: end of the billed period, or the debit date. */
  referenceDate: string;
  billTotal: string | null;
  /** Amounts of the linked bank debits; empty = none located. */
  debits: string[];
  dueDate: string | null;
  today: string;
  currency: string;
}): AuditResult {
  const { terms, billTotal, currency } = input;
  const tolerance = toDecimal(terms?.toleranceAmount ?? '0');
  const price = terms
    ? expectedPrice(terms, input.referenceDate)
    : { amount: null, discountApplied: null, note: textOrCode('CONTRACT_AUDIT_NO_CONTRACT') };
  const debited = input.debits.length ? toMoneyString(add(...input.debits)) : null;
  const notes = price.note ? [price.note] : [];
  const findings: Finding[] = [];
  let comparisons = 0;

  /** actual − reference, or null when within tolerance. */
  const beyond = (reference: string, actual: string) => {
    const delta = toDecimal(actual).minus(reference);
    return delta.abs().greaterThan(tolerance) ? delta : null;
  };

  // Level 1 vs the first figure that exists: the bill, or the debit without a bill.
  const charged = billTotal ?? debited;
  if (price.amount !== null && charged !== null) {
    comparisons += 1;
    const delta = beyond(price.amount, charged);
    if (delta) {
      const verb = textOrCode(billTotal !== null ? 'CONTRACT_AUDIT_VERB_BILLED' : 'CONTRACT_AUDIT_VERB_DEBITED');
      const up = delta.greaterThan(0);
      const lostDiscount =
        price.discountApplied !== null && up && delta.minus(price.discountApplied).abs().lessThanOrEqualTo(tolerance);
      findings.push({
        type: lostDiscount ? 'DISCOUNT_DISAPPEARED' : 'CONTRACT_MISMATCH',
        severity: up ? 'HIGH' : 'LOW',
        expected: price.amount,
        actual: toMoneyString(charged),
        delta: toMoneyString(delta),
        title: lostDiscount
          ? textOrCode('CONTRACT_AUDIT_TITLE_DISCOUNT_LOST')
          : textOrCode(up ? 'CONTRACT_AUDIT_TITLE_ABOVE' : 'CONTRACT_AUDIT_TITLE_BELOW', { verb }),
        explanation: [
          textOrCode('CONTRACT_AUDIT_EXPLAIN_MISMATCH', {
            expected: money(price.amount, currency),
            verb,
            actual: money(charged, currency),
            delta: money(delta.toString(), currency),
          }),
          lostDiscount
            ? textOrCode(terms!.discountEndsOn ? 'CONTRACT_AUDIT_LOST_DISCOUNT_UNTIL' : 'CONTRACT_AUDIT_LOST_DISCOUNT', {
                discount: money(price.discountApplied!, currency),
                until: terms!.discountEndsOn ?? '',
              })
            : null,
          price.note,
        ]
          .filter((sentence): sentence is string => sentence !== null)
          .join(' '),
      });
    }
  }

  // Level 2 vs level 3.
  let partial = false;
  if (billTotal !== null && debited !== null) {
    comparisons += 1;
    const delta = beyond(billTotal, debited);
    if (delta) {
      const overdue = input.dueDate !== null && input.today > input.dueDate;
      if (delta.isNegative() && !overdue) {
        // Paying in parts before the due date is normal: say it, do not alert.
        partial = true;
        notes.push(textOrCode('CONTRACT_AUDIT_PARTIAL_NOTE', { amount: money(delta.abs().toString(), currency) }));
      } else {
        findings.push({
          type: 'PAYMENT_MISMATCH',
          severity: delta.greaterThan(0) ? 'HIGH' : 'LOW',
          expected: toMoneyString(billTotal),
          actual: debited,
          delta: toMoneyString(delta),
          title: delta.greaterThan(0)
            ? textOrCode('CONTRACT_AUDIT_TITLE_PAYMENT_ABOVE')
            : textOrCode('CONTRACT_AUDIT_TITLE_PAID_PARTLY'),
          explanation: textOrCode('CONTRACT_AUDIT_EXPLAIN_PAYMENT', {
            billed: money(billTotal, currency),
            debited: money(debited, currency),
            delta: money(delta.toString(), currency),
          }),
        });
      }
    }
  }

  let status: AuditStatus;
  if (findings.length > 0) status = 'DIVERGENT';
  else if (partial) status = 'PARTIALLY_PAID';
  else if (billTotal !== null && debited === null) status = 'PAYMENT_NOT_FOUND';
  else if (comparisons === 0) status = 'NOT_COMPARABLE';
  else status = 'CONFORMANT';

  return {
    currency,
    contracted: price.amount,
    billed: billTotal === null ? null : toMoneyString(billTotal),
    debited,
    toleranceAmount: toMoneyString(tolerance),
    status,
    findings,
    notes,
  };
}
