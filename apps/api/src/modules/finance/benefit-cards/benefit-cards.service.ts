import { requestDigest, sameRequest } from '../ledger/request-digest';
import { householdToday } from '../../../shared/household-today';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../platform/prisma/prisma.service';
import { LedgerService, type CreateTransactionInput } from '../ledger/ledger.service';
import { AccountsService } from '../accounts/accounts.service';
import { newId } from '../../../shared/id';
import { pageSize, toCursorPage } from '../../../shared/cursor-page';
import { idempotentWrite } from '../../../shared/idempotent-write';
import { addDays, endOfMonth, formatIso, parseIso, startOfMonth } from '../../../shared/dates';
import { matchTopUps, TOP_UP_MATCH_WINDOW_DAYS } from './benefit-top-up-matching';
import { add, negate, toDecimal, toMoneyString, moneyText } from '../../../shared/money';
import { assertCurrencyPrecision } from '../../../shared/money-input';
import { hiddenAccountIds, visibleAccountsWhere, type Viewer } from '../../../platform/visibility/holder-visibility';
import { validityOfBalance, type ValidityBucket, type ValiditySummary } from './benefit-expiry';
import { actorTypeOf } from '../../../shared/audit-actor';
import { textOrCode } from '../../../shared/error-catalog';
import { auditStamp } from '../../../platform/audit/audit-event';

/** Days before a benefit balance's validity ends when the card asks for attention (issue #287). */
export const VALIDITY_ALERT_DAYS = 30;

/**
 * Meal/food benefit cards (ADR-0017).
 *
 * A card is a FinancialAccount of type MEAL_BENEFIT on the same ledger: the
 * balance is always derived, never stored. What may move such an account is
 * enforced by the ledger, not here.
 */

export const TOP_UP_CATEGORY = 'Carregamentos de benefícios';
const TYPE = 'MEAL_BENEFIT' as const;

interface CardSettings {
  lastFour?: string;
  /** Planned monthly top-up: a forecast, never a movement. */
  expectedTopUpAmount?: string;
  expectedTopUpDay?: number;
  /** Days before a validity end when the balance asks for attention (issue #287). */
  validityAlertDays?: number;
}

export interface CardInput {
  /** Whole days, 0 to 365. null restores the default. */
  validityAlertDays?: number | null;
  name?: string;
  issuerName?: string | null;
  lastFour?: string | null;
  holderPersonId?: string | null;
  notes?: string;
  openingBalance?: string;
  expectedTopUpAmount?: string | null;
  expectedTopUpDay?: number | null;
}

export interface MovementInput {
  amount: string;
  date: Date;
  description?: string;
  idempotencyKey?: string;
  /** Top-ups only: last civil day the loaded value is valid (issue #287). */
  validUntil?: Date;
}

/** What a repeated request must share with the movement already written. */
interface ReplayShape {
  kind: 'EXPENSE' | 'BENEFIT_LOAD';
  date: Date;
  accountLines: Array<[accountId: string, amount: string]>;
  categoryId?: string;
  reversalOfId?: string;
  /** Only compared when the request sent one. */
  description?: string;
  /** Top-ups: the stored validity must match, including "none" (null). */
  validUntil?: string | null;
  /** The whole request (FIN-009). */
  digest: string;
}

export interface PurchaseInput extends MovementInput {
  categoryId: string;
  description: string;
  /** Part of the total paid with other money (bank account or cash). */
  otherPayment?: { accountId: string; amount: string };
}

/** System counterpart of top-ups; created on first use, once per household. */
/** The service's client, or the client of an open transaction. */
type BenefitDb = PrismaService | Prisma.TransactionClient;

export async function ensureTopUpCategory(tx: Prisma.TransactionClient, householdId: string): Promise<string> {
  // A NULL parent does not take part in the unique index, hence the advisory lock.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`benefit-category:${householdId}`}))`;
  const found = await tx.category.findFirst({
    where: { householdId, parentId: null, type: 'INCOME', name: TOP_UP_CATEGORY },
    select: { id: true },
  });
  if (found) return found.id;
  // Root names are unique: an expense category the household gave this name keeps it.
  const taken = await tx.category.count({ where: { householdId, parentId: null, name: TOP_UP_CATEGORY } });
  const name = taken > 0 ? `${TOP_UP_CATEGORY} (2)` : TOP_UP_CATEGORY;
  if (taken > 0) {
    const suffixed = await tx.category.findFirst({ where: { householdId, parentId: null, type: 'INCOME', name }, select: { id: true } });
    if (suffixed) return suffixed.id;
  }
  const id = newId();
  await tx.category.create({ data: { id, householdId, name, type: 'INCOME' } });
  return id;
}

/**
 * Locks the purchase and checks that `amount` can still go back to the card.
 * Same row lock as cancel(): concurrent reversals and cancellations queue here.
 */
export async function assertReversible(
  tx: Prisma.TransactionClient,
  householdId: string,
  cardId: string,
  purchaseId: string,
  amount: string,
  date: Date,
  currency: string,
  /** The amount was entered by a person (D8 applies). A statement line is not. */
  typed = false,
): Promise<{ categoryId: string; description: string }> {
  await tx.$queryRaw`SELECT id FROM finance.transactions WHERE id = ${purchaseId}::uuid AND "householdId" = ${householdId}::uuid FOR UPDATE`;
  const original = await tx.transaction.findFirst({
    where: { id: purchaseId, householdId },
    include: {
      postings: true,
      reversals: { where: { status: { not: 'CANCELLED' } }, include: { postings: true } },
      refundsReceived: { where: { unlinkedAt: null }, select: { amount: true } },
    },
  });
  const debit = original?.postings.find((p) => p.accountId === cardId);
  if (!original || !debit) throw new NotFoundException({ messageCode: 'BENEFIT_PURCHASE_NOT_ON_CARD' });
  if (original.kind !== 'EXPENSE' || original.status === 'CANCELLED' || original.reversalOfId || !debit.amount.isNegative()) {
    throw new BadRequestException({ messageCode: 'BENEFIT_PURCHASE_NOT_REFUNDABLE' });
  }
  if (date < original.date) throw new BadRequestException({ messageCode: 'BENEFIT_REFUND_BEFORE_PURCHASE' });
  const alreadyReversed = add(
    ...original.reversals.flatMap((r) => r.postings.filter((p) => p.accountId === cardId).map((p) => p.amount.toString())),
  );
  const remaining = toDecimal(debit.amount.toString()).negated().minus(alreadyReversed);
  if (toDecimal(amount).greaterThan(remaining)) {
    throw new BadRequestException({
      messageCode: 'BENEFIT_REFUND_EXCEEDS_REMAINING',
      messageParams: { remaining: moneyText(remaining, currency) },
    });
  }
  // Reversals and money received elsewhere together never exceed the purchase.
  const category = original.postings.find((p) => p.categoryId !== null)!;
  const returned = add(
    ...original.reversals.flatMap((r) => r.postings.filter((p) => p.categoryId !== null).map((p) => p.amount.toString())),
  ).negated();
  const refunded = add(...original.refundsReceived.map((l) => l.amount.toString()));
  const left = toDecimal(category.amount.toString()).minus(returned).minus(refunded);
  if (typed) assertCurrencyPrecision(amount, currency, 'amount', remaining, left);
  if (toDecimal(amount).greaterThan(left)) {
    throw new BadRequestException({
      messageCode: 'BENEFIT_REFUND_LINKS_LEFT',
      messageParams: { left: moneyText(left, currency) },
    });
  }
  return {
    categoryId: category.categoryId!,
    description: original.description,
  };
}

const settingsOf = (value: Prisma.JsonValue | null): CardSettings =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/** Keys of the card settings kept in `extraIdentifiers`; a patch naming any of them rewrites them. */
const SETTING_KEYS = ['lastFour', 'expectedTopUpAmount', 'expectedTopUpDay', 'validityAlertDays'] as const;

/** Applies a patch: undefined keeps the value, null or '' removes it. */
function mergeSettings(current: CardSettings, input: CardInput, currency: string): CardSettings {
  const next: Record<string, unknown> = { ...current };
  for (const key of SETTING_KEYS) {
    const value = input[key];
    if (value === undefined) continue;
    if (value === null || value === '') delete next[key];
    else next[key] = value;
  }
  const amount = next.expectedTopUpAmount as string | undefined;
  if (amount !== undefined) {
    if (!toDecimal(amount).greaterThan(0)) {
      throw new BadRequestException({ messageCode: 'BENEFIT_TOP_UP_NOT_POSITIVE' });
    }
    assertCurrencyPrecision(amount, currency, 'expectedTopUpAmount', current.expectedTopUpAmount);
    next.expectedTopUpAmount = toMoneyString(amount);
  }
  const window = next.validityAlertDays as number | undefined;
  if (window !== undefined && (!Number.isInteger(window) || window < 0 || window > 365)) {
    throw new BadRequestException({ messageCode: 'BENEFIT_WARNING_WINDOW_RANGE' });
  }
  return next;
}

function assertPositive(amount: string, label = textOrCode('BENEFIT_LABEL_AMOUNT')): void {
  if (!toDecimal(amount).greaterThan(0)) {
    throw new BadRequestException({ messageCode: 'BENEFIT_AMOUNT_NOT_POSITIVE', messageParams: { label } });
  }
}

/** What the card pays of a purchase: the total, less what other money covers. */
function cardShare(amount: string, otherAmount?: string): string {
  assertPositive(amount);
  if (otherAmount === undefined) return toDecimal(amount).toString();
  assertPositive(otherAmount, textOrCode('BENEFIT_LABEL_OTHER_PAYMENT'));
  const share = toDecimal(amount).minus(otherAmount);
  if (!share.greaterThan(0)) throw new BadRequestException({ messageCode: 'BENEFIT_OTHER_PAYMENT_TOO_HIGH' });
  return share.toString();
}

/** Newest first, with the posting id as the last key so the order is total (cursor-page contract). */
const NEWEST_FIRST: Prisma.PostingOrderByWithRelationInput[] = [
  { transaction: { date: 'desc' } },
  { transaction: { createdAt: 'desc' } },
  { transaction: { id: 'desc' } },
  { id: 'desc' },
];

type CursorAnchor = { id: string; transaction: { id: string; date: Date; createdAt: Date } };

/** Rows strictly older than `a` in the NEWEST_FIRST order. */
function olderThan(a: CursorAnchor): Prisma.PostingWhereInput {
  const { date, createdAt } = a.transaction;
  return {
    OR: [
      { transaction: { date: { lt: date } } },
      { transaction: { date, createdAt: { lt: createdAt } } },
      { transaction: { date, createdAt, id: { lt: a.transaction.id } } },
      { transaction: { date, createdAt, id: a.transaction.id }, id: { lt: a.id } },
    ],
  };
}

@Injectable()
export class BenefitCardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly accounts: AccountsService,
  ) {}

  /** The household's civil date, for the defaults of the requests. */
  today(householdId: string): Promise<Date> {
    return householdToday(this.prisma, householdId);
  }

  /** Cards with balances, month activity and per-currency totals. */
  async overview(householdId: string, viewer: Viewer, requested?: Date, holderPersonId?: string) {
    const today = await this.today(householdId);
    const reference = requested ?? today;
    const from = startOfMonth(reference);
    const to = endOfMonth(reference);
    const balances = (await this.accounts.listWithBalances(householdId, viewer)).filter(
      (a) => a.type === TYPE && (!holderPersonId || a.holderPersonId === holderPersonId),
    );
    const ids = balances.map((a) => a.id);

    const [rows, lines] = await Promise.all([
      this.prisma.financialAccount.findMany({
        where: { householdId, id: { in: ids } },
        select: { id: true, extraIdentifiers: true },
      }),
      this.prisma.posting.findMany({
        where: {
          accountId: { in: ids },
          transaction: { householdId, status: { not: 'CANCELLED' }, date: { gte: from, lte: to } },
        },
        select: {
          accountId: true,
          amount: true,
          currency: true,
          transaction: {
            select: {
              kind: true,
              postings: {
                where: { categoryId: { not: null } },
                select: { categoryId: true, category: { select: { name: true } } },
              },
            },
          },
        },
      }),
    ]);

    const loadLines = await this.prisma.posting.findMany({
      where: {
        accountId: { in: ids },
        transaction: { householdId, kind: 'BENEFIT_LOAD', status: { not: 'CANCELLED' } },
      },
      select: { accountId: true, amount: true, transaction: { select: { benefitValidUntil: true } } },
    });
    // Credits that are not loads (transfers in, refunds, adjustments) have no validity.
    const outsideCredits = await this.prisma.posting.findMany({
      where: {
        accountId: { in: ids },
        amount: { gt: 0 },
        transaction: { householdId, kind: { not: 'BENEFIT_LOAD' }, status: { not: 'CANCELLED' } },
      },
      select: { accountId: true, amount: true },
    });
    const settings = new Map(rows.map((r) => [r.id, settingsOf(r.extraIdentifiers)]));
    const todayIso = formatIso(today);
    const validity = new Map<string, ValiditySummary>();
    for (const card of balances) {
      const loads: ValidityBucket[] = loadLines
        .filter((l) => l.accountId === card.id)
        .map((l) => ({
          amount: l.amount.toString(),
          validUntil: l.transaction.benefitValidUntil ? formatIso(l.transaction.benefitValidUntil) : null,
        }));
      // The opening balance is a column of the account, not a posting: without it, spending on a card
      // that started with money would not be taken from the dated loads first (ADR-0039 §3).
      const outside = add(card.openingBalance, ...outsideCredits.filter((p) => p.accountId === card.id).map((p) => p.amount.toString()));
      validity.set(
        card.id,
        validityOfBalance(loads, card.balance, todayIso, settings.get(card.id)?.validityAlertDays ?? VALIDITY_ALERT_DAYS, outside),
      );
    }

    const activity = new Map<string, { topUps: string; spent: string }>();
    const categories = new Map<string, { categoryId: string; name: string; currency: string; amount: string }>();
    for (const line of lines) {
      const entry = activity.get(line.accountId!) ?? { topUps: '0', spent: '0' };
      if (line.transaction.kind === 'BENEFIT_LOAD') {
        entry.topUps = toMoneyString(add(entry.topUps, line.amount.toString()));
      } else if (line.transaction.kind === 'EXPENSE') {
        // Debits are negative on the card; reversals are positive and net out.
        const spent = negate(line.amount.toString()).toString();
        entry.spent = toMoneyString(add(entry.spent, spent));
        const category = line.transaction.postings[0];
        if (category?.categoryId) {
          const key = `${category.categoryId}|${line.currency}`;
          categories.set(key, {
            categoryId: category.categoryId,
            name: category.category?.name ?? '',
            currency: line.currency,
            amount: toMoneyString(add(categories.get(key)?.amount ?? '0', spent)),
          });
        }
      }
      activity.set(line.accountId!, entry);
    }

    const totals = new Map<string, string>();
    for (const card of balances) {
      totals.set(card.currency, toMoneyString(add(totals.get(card.currency) ?? '0', card.balance)));
    }

    return {
      period: { from: formatIso(from), to: formatIso(to) },
      cards: balances.map((card) => {
        const s = settings.get(card.id) ?? {};
        const month = activity.get(card.id) ?? { topUps: '0', spent: '0' };
        return {
          id: card.id,
          name: card.name,
          currency: card.currency,
          country: card.country,
          issuerName: card.institutionName,
          lastFour: s.lastFour ?? null,
          holderPersonId: card.holderPersonId,
          status: card.status,
          notes: card.notes,
          openingBalance: card.openingBalance,
          hasMovements: card.hasMovements,
          balance: card.balance,
          /** Balance split by registered validity; alert when something expires soon. */
          validity: validity.get(card.id)!,
          validityAlertDays: s.validityAlertDays ?? VALIDITY_ALERT_DAYS,
          expectedTopUp: s.expectedTopUpAmount ? { amount: s.expectedTopUpAmount, day: s.expectedTopUpDay ?? null } : null,
          month: {
            topUps: toMoneyString(month.topUps),
            spent: toMoneyString(month.spent),
            /** Confirmed top-ups minus forecast; null when there is no forecast. */
            topUpDifference: s.expectedTopUpAmount ? toMoneyString(toDecimal(month.topUps).minus(s.expectedTopUpAmount)) : null,
          },
        };
      }),
      /** Benefit value per currency, apart from bank balances. Never converted. */
      totalsByCurrency: [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, balance]) => ({ currency, balance })),
      /** What benefit cards paid this month, per category and currency. */
      monthByCategory: [...categories.values()].sort(
        (a, b) => a.currency.localeCompare(b.currency) || toDecimal(b.amount).comparedTo(toDecimal(a.amount)),
      ),
    };
  }

  /** Balances that expire within their card's window: what the attention list reads (issue #287). */
  async expiringValidity(householdId: string, viewer: Viewer) {
    const { cards } = await this.overview(householdId, viewer);
    return cards.flatMap((card) =>
      card.validity.expiringSoon.map((e) => ({
        cardId: card.id,
        cardName: card.name,
        currency: card.currency,
        validUntil: e.validUntil,
        amount: e.amount,
      })),
    );
  }

  /**
   * Monthly benefit report: what each card had, received, spent and kept, by
   * category, plus the spending power of the household at month end. Spending
   * power puts money and benefits side by side and their sum is labelled as
   * such: it is NOT net worth, which excludes benefits (ADR-0017).
   */
  async report(householdId: string, viewer: Viewer, reference: Date, holderPersonId?: string) {
    const from = startOfMonth(reference);
    const to = endOfMonth(reference);
    const accounts = await this.prisma.financialAccount.findMany({
      where: {
        householdId,
        kind: 'ASSET',
        status: { not: 'CLOSED' },
        ...(holderPersonId ? { holderPersonId } : {}),
      },
      select: { id: true, name: true, type: true, currency: true, holderPersonId: true, openingBalance: true, openingBalanceDate: true },
      orderBy: { name: 'asc' },
    });
    const posted = { householdId, status: { not: 'CANCELLED' as const } };
    // Balances are summed by the database: loading the history of every asset
    // account exceeded the query parameter limit and failed the whole report.
    const sums = await this.prisma.posting.groupBy({
      by: ['accountId', 'currency'],
      where: { accountId: { in: accounts.map((a) => a.id) }, transaction: { ...posted, date: { lte: to } } },
      _sum: { amount: true },
    });
    const history = new Map(sums.map((s) => [`${s.accountId}|${s.currency}`, s._sum.amount?.toString() ?? '0']));
    // Detail is only needed for the benefit cards, and only for the month.
    const lines = await this.prisma.posting.findMany({
      where: {
        accountId: { in: accounts.filter((a) => a.type === TYPE).map((a) => a.id) },
        transaction: { ...posted, date: { gte: from, lte: to } },
      },
      select: {
        accountId: true,
        amount: true,
        currency: true,
        transaction: {
          select: {
            id: true,
            kind: true,
            date: true,
            description: true,
            reversalOfId: true,
            postings: { where: { categoryId: { not: null } }, select: { categoryId: true, category: { select: { name: true } } } },
          },
        },
      },
    });

    const byAccount = new Map<string, typeof lines>();
    for (const line of lines) byAccount.set(line.accountId!, [...(byAccount.get(line.accountId!) ?? []), line]);
    const categories = new Map<string, { categoryId: string; name: string; currency: string; amount: string }>();
    const topUps: Array<{
      transactionId: string;
      cardId: string;
      cardName: string;
      date: string;
      amount: string;
      currency: string;
      description: string;
    }> = [];
    const power = new Map<string, { money: string; benefits: string }>();
    const cards = [];

    for (const account of accounts) {
      const postedTotal = history.get(`${account.id}|${account.currency}`);
      const existed = account.openingBalanceDate <= to || postedTotal !== undefined;
      if (!existed) continue;
      const closing = toMoneyString(add(account.openingBalance.toString(), postedTotal ?? '0'));
      const total = power.get(account.currency) ?? { money: '0', benefits: '0' };
      if (account.type !== TYPE) {
        total.money = toMoneyString(add(total.money, closing));
        power.set(account.currency, total);
        continue;
      }
      total.benefits = toMoneyString(add(total.benefits, closing));
      power.set(account.currency, total);

      const month = (byAccount.get(account.id) ?? []).filter((l) => l.currency === account.currency);
      const sum = (list: typeof month) => add(...list.map((l) => l.amount.toString()));
      const loads = month.filter((l) => l.transaction.kind === 'BENEFIT_LOAD');
      const purchases = month.filter((l) => l.transaction.kind === 'EXPENSE' && !l.transaction.reversalOfId);
      const reversals = month.filter((l) => l.transaction.kind === 'EXPENSE' && l.transaction.reversalOfId);
      const selfFunded = month.filter((l) => l.transaction.kind !== 'EXPENSE' && l.transaction.kind !== 'BENEFIT_LOAD');
      const spent = negate(sum(purchases).toString()).toString();
      const reversed = sum(reversals).toString();
      const opening = toDecimal(closing).minus(sum(month));
      cards.push({
        id: account.id,
        name: account.name,
        currency: account.currency,
        holderPersonId: account.holderPersonId,
        openingBalance: toMoneyString(opening),
        topUps: toMoneyString(sum(loads)),
        /** Money moved in from the household's own accounts, and adjustments. */
        otherIn: toMoneyString(sum(selfFunded)),
        purchases: toMoneyString(spent),
        reversals: toMoneyString(reversed),
        closingBalance: closing,
      });
      for (const l of loads) {
        topUps.push({
          transactionId: l.transaction.id,
          cardId: account.id,
          cardName: account.name,
          date: formatIso(l.transaction.date),
          amount: toMoneyString(l.amount.toString()),
          currency: l.currency,
          description: l.transaction.description,
        });
      }
      for (const l of [...purchases, ...reversals]) {
        const category = l.transaction.postings[0];
        if (!category?.categoryId) continue;
        const key = `${category.categoryId}|${l.currency}`;
        categories.set(key, {
          categoryId: category.categoryId,
          name: category.category?.name ?? '',
          currency: l.currency,
          amount: toMoneyString(add(categories.get(key)?.amount ?? '0', negate(l.amount.toString()).toString())),
        });
      }
    }

    return {
      period: { from: formatIso(from), to: formatIso(to) },
      cards,
      topUps: topUps.sort((a, b) => a.date.localeCompare(b.date) || a.transactionId.localeCompare(b.transactionId)),
      byCategory: [...categories.values()].sort(
        (a, b) => a.currency.localeCompare(b.currency) || toDecimal(b.amount).comparedTo(toDecimal(a.amount)),
      ),
      /** Per currency, never converted. `total` is spending power, not net worth. */
      spendingPower: [...power.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, p]) => ({
          currency,
          money: toMoneyString(p.money),
          benefits: toMoneyString(p.benefits),
          total: toMoneyString(add(p.money, p.benefits)),
        })),
    };
  }

  async create(
    householdId: string,
    input: CardInput & { name: string; currency: string; country?: string; openingBalanceDate?: Date },
    actorId?: string,
  ) {
    if (!input.name.trim()) throw new BadRequestException({ messageCode: 'BENEFIT_NAME_EMPTY' });
    const settings = mergeSettings({}, input, input.currency);
    const account = await this.accounts.create(
      householdId,
      {
        name: input.name.trim(),
        kind: 'ASSET',
        type: TYPE,
        currency: input.currency,
        country: input.country,
        institutionName: input.issuerName ?? undefined,
        holderPersonId: input.holderPersonId,
        openingBalance: input.openingBalance,
        openingBalanceDate: input.openingBalanceDate,
        notes: input.notes,
        extraIdentifiers: { ...settings },
      },
      actorId,
    );
    return { id: account.id };
  }

  async update(householdId: string, id: string, input: CardInput, actorId?: string) {
    const card = await this.assertCard(householdId, id);
    const touchesSettings = SETTING_KEYS.some((key) => input[key] !== undefined);
    await this.accounts.update(
      householdId,
      id,
      {
        name: input.name,
        notes: input.notes,
        institutionName: input.issuerName,
        holderPersonId: input.holderPersonId,
        openingBalance: input.openingBalance,
        extraIdentifiers: touchesSettings ? { ...mergeSettings(settingsOf(card.extraIdentifiers), input, card.currency) } : undefined,
        // The settings object is replaced whole, so a save from a stale read must not win:
        // the account layer compares this version under its row lock and refuses a change.
        expectedUpdatedAt: touchesSettings ? card.updatedAt.toISOString() : undefined,
      },
      actorId,
    );
    return { id };
  }

  async archive(householdId: string, id: string, actorId?: string) {
    await this.assertCard(householdId, id);
    return this.accounts.archive(householdId, id, actorId);
  }

  async reactivate(householdId: string, id: string, actorId?: string) {
    await this.assertCard(householdId, id);
    return this.accounts.reactivate(householdId, id, actorId);
  }

  /**
   * The card's movements, newest first, one page at a time. The cursor is the id of the
   * last row of the previous page, and the next page starts strictly older than it: a
   * keyset on (date, createdAt, transaction id, posting id), so no row repeats or is lost.
   * Cancelled rows stay visible but do not count.
   *
   * `balanceAfter` is the running balance at each row. A page starts from the opening
   * balance plus every counted movement older than it, read with one aggregate, so a
   * later page never loads the history before it. With `reversibleOnly`, only the
   * purchases that can still be reversed are returned and `balanceAfter` is null: the
   * import that asks for them does not use it.
   */
  async movements(
    householdId: string,
    id: string,
    viewer: Viewer,
    query: { limit?: number; cursor?: string; reversibleOnly?: boolean } = {},
  ) {
    await this.assertVisibleCard(householdId, id, viewer);
    const card = await this.assertCard(householdId, id);
    const limit = pageSize(query.limit);
    const scope: Prisma.PostingWhereInput = { accountId: id, currency: card.currency, transaction: { householdId } };

    let anchor: CursorAnchor | null = null;
    if (query.cursor) {
      const found = await this.prisma.posting.findFirst({
        where: { id: query.cursor, ...scope },
        select: { id: true, transaction: { select: { id: true, date: true, createdAt: true } } },
      });
      // A cursor that is not a movement of this card answers an empty page, as the import preview does.
      if (!found) return { cardId: id, currency: card.currency, movements: [], nextCursor: null };
      anchor = found;
    }

    const reversibleFilter: Prisma.PostingWhereInput = {
      amount: { lt: 0 },
      transaction: { householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' }, reversalOfId: null },
    };
    const page: Prisma.PostingWhereInput[] = [scope, ...(query.reversibleOnly ? [reversibleFilter] : [])];
    if (anchor) page.push(olderThan(anchor));

    const findLines = (db: BenefitDb) =>
      db.posting.findMany({
        where: { AND: page },
        orderBy: NEWEST_FIRST,
        take: query.reversibleOnly ? limit : limit + 1,
        select: {
          id: true,
          amount: true,
          transaction: {
            select: {
              id: true,
              kind: true,
              status: true,
              date: true,
              createdAt: true,
              description: true,
              provenance: true,
              reversalOfId: true,
              reversals: {
                where: { status: { not: 'CANCELLED' } },
                select: { postings: { where: { accountId: id }, select: { amount: true } } },
              },
              postings: {
                select: {
                  accountId: true,
                  amount: true,
                  currency: true,
                  account: { select: { name: true } },
                  category: { select: { name: true } },
                },
              },
            },
          },
        },
      });

    let lines: Awaited<ReturnType<typeof findLines>>;
    let running: Prisma.Decimal | null = null;
    if (query.reversibleOnly) {
      lines = await findLines(this.prisma);
    } else {
      // Balance after the first row of this page = opening + every counted movement up to it.
      // Rows strictly older than the anchor are exactly those up to and including the first row.
      // One snapshot for both reads: a movement written between them would shift every balance.
      const [found, counted] = await this.prisma.$transaction(
        async (tx) =>
          [
            await findLines(tx),
            await tx.posting.aggregate({
              where: {
                AND: [scope, { transaction: { status: { not: 'CANCELLED' } } }, ...(anchor ? [olderThan(anchor)] : [])],
              },
              _sum: { amount: true },
            }),
          ] as const,
        { isolationLevel: 'RepeatableRead' },
      );
      lines = found;
      running = new Prisma.Decimal(card.openingBalance.toString()).plus((counted._sum.amount ?? 0).toString());
    }

    const { items, nextCursor } = query.reversibleOnly
      ? { items: lines, nextCursor: lines.length === limit ? lines[lines.length - 1]!.id : null }
      : toCursorPage(lines, limit);

    const rows = items.map(({ amount, transaction: t }) => {
      const cancelled = t.status === 'CANCELLED';
      let balanceAfter: string | null = null;
      if (running !== null) {
        balanceAfter = cancelled ? null : toMoneyString(running.toString());
        if (!cancelled) running = running.minus(amount.toString());
      }
      const category = t.postings.find((p) => p.category !== null);
      const others =
        t.kind === 'EXPENSE' ? t.postings.filter((p) => p.accountId !== null && p.accountId !== id && p.currency === card.currency) : [];
      const reversed = add(...t.reversals.flatMap((r) => r.postings.map((p) => p.amount.toString())));
      const paidByCard = toDecimal(amount.toString()).negated();
      const reversible =
        !cancelled && t.kind === 'EXPENSE' && !t.reversalOfId && paidByCard.greaterThan(0) ? paidByCard.minus(reversed) : toDecimal('0');
      return {
        transactionId: t.id,
        date: formatIso(t.date),
        kind: t.kind,
        status: t.status,
        provenance: t.provenance,
        description: t.description,
        category: category?.category?.name ?? null,
        /** Signed effect on this card. */
        amount: toMoneyString(amount.toString()),
        balanceAfter,
        reversalOfId: t.reversalOfId,
        reversibleAmount: toMoneyString(reversible),
        /** Other money used in the same purchase (mixed payment). */
        otherPayments: others.map((p) => ({
          accountName: p.account?.name ?? '',
          amount: toMoneyString(toDecimal(p.amount.toString()).negated()),
        })),
      };
    });

    return {
      cardId: id,
      currency: card.currency,
      movements: query.reversibleOnly ? rows.filter((r) => r.reversibleAmount !== '0.000000') : rows,
      nextCursor,
    };
  }

  /**
   * Read-only: for each top-up of this card, the bank movements that could be its
   * source (issue #288). Candidates are bank-side TRANSFER outflows in the same
   * currency, from accounts that are not benefit cards and that the viewer can see
   * (ADR-0050), within the match window. Each suggestion carries the decision a
   * person already took, if any. Nothing is written here.
   */
  async topUpMatches(householdId: string, id: string, viewer: Viewer) {
    return this.matchesWith(this.prisma, householdId, id, viewer);
  }

  /** The matches, read through `db`: inside a transaction they see the locked state. */
  private async matchesWith(db: BenefitDb, householdId: string, id: string, viewer: Viewer) {
    const card = await this.assertCard(householdId, id, db);
    const hidden = await hiddenAccountIds(db, householdId, viewer);

    const topUpRows = await db.transaction.findMany({
      where: {
        householdId,
        kind: 'BENEFIT_LOAD',
        status: { not: 'CANCELLED' },
        postings: { some: { accountId: id } },
      },
      select: {
        id: true,
        date: true,
        postings: { where: { accountId: id }, select: { amount: true } },
      },
    });
    const topUps = topUpRows.map((t) => ({
      id: t.id,
      date: formatIso(t.date),
      amount: t.postings[0]?.amount.toString() ?? '0',
      currency: card.currency,
    }));
    if (topUps.length === 0) return { cardId: id, currency: card.currency, matches: [] };

    const days = topUps.map((t) => parseIso(t.date).getTime());
    const from = addDays(new Date(Math.min(...days)), -TOP_UP_MATCH_WINDOW_DAYS);
    const to = addDays(new Date(Math.max(...days)), TOP_UP_MATCH_WINDOW_DAYS);

    const outflowRows = await db.posting.findMany({
      where: {
        amount: { lt: 0 },
        currency: card.currency,
        account: { householdId, type: { not: TYPE } },
        ...(hidden.length ? { accountId: { notIn: hidden } } : {}),
        transaction: {
          householdId,
          kind: 'TRANSFER',
          status: { not: 'CANCELLED' },
          date: { gte: from, lte: to },
        },
      },
      select: {
        amount: true,
        transaction: {
          select: {
            id: true,
            date: true,
            description: true,
            postings: { select: { accountId: true } },
          },
        },
      },
    });

    const bankMovements = new Map(
      outflowRows.map((p) => [p.transaction.id, { date: formatIso(p.transaction.date), description: p.transaction.description }]),
    );
    const outflows = outflowRows.map((p) => ({
      transactionId: p.transaction.id,
      date: formatIso(p.transaction.date),
      amount: p.amount.abs().toString(),
      currency: card.currency,
      alreadyLoadsCard: p.transaction.postings.some((q) => q.accountId === id),
    }));

    const decided = await db.benefitTopUpLink.findMany({
      where: { householdId, topUpId: { in: topUpRows.map((t) => t.id) } },
      select: { topUpId: true, bankTransactionId: true, status: true },
    });
    const decisionOf = new Map(decided.map((d) => [`${d.topUpId}:${d.bankTransactionId}`, d.status]));

    const topUpById = new Map(topUps.map((t) => [t.id, { date: t.date, amount: t.amount, currency: t.currency }]));
    const matches = matchTopUps(topUps, outflows).map((m) => ({
      topUpId: m.topUpId,
      /** The top-up itself, so the screen needs no movement list to show it. */
      topUp: topUpById.get(m.topUpId) ?? null,
      suggestions: m.suggestions.map((s) => ({
        ...s,
        date: bankMovements.get(s.transactionId)?.date ?? null,
        description: bankMovements.get(s.transactionId)?.description ?? null,
        decision: decisionOf.get(`${m.topUpId}:${s.transactionId}`) ?? null,
      })),
    }));
    return { cardId: id, currency: card.currency, matches };
  }

  /**
   * Records a person's decision on where a top-up came from (issue #288). Only a pair
   * that the current suggestions produce can be decided. Writes a link and an audit
   * event; never changes a transaction or a balance. Repeating the same decision is a
   * no-op. A top-up, and a bank movement, can have at most one CONFIRMED link.
   */
  async decideTopUpLink(
    householdId: string,
    id: string,
    input: { topUpId: string; bankTransactionId: string; decision: 'CONFIRMED' | 'REJECTED' },
    viewer: Viewer & { userId: string },
  ) {
    return this.prisma.$transaction(async (tx) => {
      // Lock both movements first (edits of a transaction also write its row, so they
      // wait here), then check the suggestions against the locked state.
      await tx.$queryRaw`
        SELECT id FROM finance.transactions
        WHERE id IN (${input.topUpId}::uuid, ${input.bankTransactionId}::uuid)
          AND "householdId" = ${householdId}::uuid
        ORDER BY id
        FOR UPDATE`;
      const result = await this.matchesWith(tx, householdId, id, viewer);
      const match = result.matches.find((m) => m.topUpId === input.topUpId);
      if (!match) throw new NotFoundException({ messageCode: 'BENEFIT_TOP_UP_NOT_FOUND' });
      const suggestion = match.suggestions.find((s) => s.transactionId === input.bankTransactionId);
      if (!suggestion) throw new BadRequestException({ messageCode: 'BENEFIT_MATCH_NOT_SUGGESTED' });

      if (input.decision === 'CONFIRMED') {
        const clash = await tx.benefitTopUpLink.findFirst({
          where: {
            householdId,
            status: 'CONFIRMED',
            NOT: { topUpId: input.topUpId, bankTransactionId: input.bankTransactionId },
            OR: [{ topUpId: input.topUpId }, { bankTransactionId: input.bankTransactionId }],
            // A link whose load or movement was cancelled no longer holds it (senior review, 01 FIN-05).
            topUp: { status: { not: 'CANCELLED' } },
            bankTransaction: { status: { not: 'CANCELLED' } },
          },
          select: { id: true },
        });
        if (clash) throw new ConflictException({ messageCode: 'BENEFIT_LINK_ALREADY_CONFIRMED' });
      }

      const now = new Date();
      const link = await tx.benefitTopUpLink.upsert({
        where: {
          topUpId_bankTransactionId: { topUpId: input.topUpId, bankTransactionId: input.bankTransactionId },
        },
        create: {
          id: newId(),
          householdId,
          topUpId: input.topUpId,
          bankTransactionId: input.bankTransactionId,
          matchKind: suggestion.kind,
          status: input.decision,
          decidedBy: viewer.userId,
          decidedAt: now,
        },
        update: { status: input.decision, matchKind: suggestion.kind, decidedBy: viewer.userId, decidedAt: now },
        select: { id: true, topUpId: true, bankTransactionId: true, matchKind: true, status: true },
      });

      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId,
          actorType: actorTypeOf(viewer.userId),
          actorId: viewer.userId,
          action: `benefit_top_up_link.${input.decision.toLowerCase()}`,
          entityType: 'Transaction',
          entityId: input.topUpId,
        },
      });
      return link;
    });
  }

  /** Confirmed top-up. Neither free income nor expense. */
  async topUp(householdId: string, id: string, input: MovementInput, actorId?: string) {
    const card = await this.assertCard(householdId, id);
    assertPositive(input.amount);
    const same: ReplayShape = {
      kind: 'BENEFIT_LOAD',
      digest: requestDigest('benefit-top-up', { ...input, cardId: id }),
      date: input.date,
      accountLines: [[id, input.amount]],
      description: input.description?.trim() || undefined,
      validUntil: input.validUntil ? formatIso(input.validUntil) : null,
    };
    return this.writeOnce(householdId, input.idempotencyKey, same, async (tx, key) => {
      // After the replay check: a key recorded before D8 must still find its movement.
      assertCurrencyPrecision(input.amount, card.currency, 'amount');
      const categoryId = await ensureTopUpCategory(tx, householdId);
      return {
        householdId,
        kind: 'BENEFIT_LOAD',
        description: input.description?.trim() || textOrCode('BENEFIT_TOP_UP_DESCRIPTION', { cardName: card.name }),
        date: input.date,
        idempotencyKey: key,
        actorId,
        benefitValidUntil: input.validUntil,
        postings: [
          { accountId: id, amount: toMoneyString(input.amount), currency: card.currency },
          { categoryId, amount: negate(input.amount).toString(), currency: card.currency },
        ],
      };
    });
  }

  /** Visible accounts that may pay the rest of a mixed purchase: the ones `purchase` accepts, while active. */
  async paymentAccounts(householdId: string, id: string, viewer: Viewer): Promise<Array<{ id: string; name: string }>> {
    const card = await this.assertCard(householdId, id);
    return this.prisma.financialAccount.findMany({
      where: {
        householdId,
        kind: 'ASSET',
        type: { not: TYPE },
        status: 'ACTIVE',
        currency: card.currency,
        ...visibleAccountsWhere(viewer),
      },
      select: { id: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  /**
   * What a purchase would leave on the card, by the same rules that record it. A purchase above the
   * balance is accepted (ADR-0017), so the screen asks the person first when `overdraws` is true.
   */
  async previewPurchase(householdId: string, id: string, input: { amount: string; otherAmount?: string }, viewer: Viewer) {
    const card = await this.assertCard(householdId, id);
    const share = cardShare(input.amount, input.otherAmount);
    assertCurrencyPrecision(input.amount, card.currency, 'amount');
    if (input.otherAmount !== undefined) assertCurrencyPrecision(input.otherAmount, card.currency, 'otherAmount');
    const account = (await this.accounts.listWithBalances(householdId, viewer)).find((a) => a.id === id);
    if (!account) throw new NotFoundException({ messageCode: 'BENEFIT_CARD_NOT_FOUND' });
    const balanceAfter = toDecimal(account.balance).minus(share);
    return {
      cardAmount: toMoneyString(share),
      balance: account.balance,
      balanceAfter: toMoneyString(balanceAfter.toString()),
      overdraws: balanceAfter.isNegative(),
    };
  }

  /** A purchase is ONE expense, however many means of payment it used. */
  async purchase(householdId: string, id: string, input: PurchaseInput, actorId?: string) {
    const card = await this.assertCard(householdId, id);
    const other = input.otherPayment;
    const cardDebit = negate(cardShare(input.amount, other?.amount)).toString();

    const same: ReplayShape = {
      kind: 'EXPENSE',
      digest: requestDigest('benefit-purchase', { ...input, cardId: id }),
      date: input.date,
      accountLines: [[id, cardDebit], ...(other ? [[other.accountId, negate(other.amount).toString()] as [string, string]] : [])],
      categoryId: input.categoryId,
      description: input.description.trim(),
    };
    return this.writeOnce(householdId, input.idempotencyKey, same, async (tx, key) => {
      assertCurrencyPrecision(input.amount, card.currency, 'amount');
      if (other) assertCurrencyPrecision(other.amount, card.currency, 'otherPayment.amount');
      const category = await tx.category.findFirst({
        where: { id: input.categoryId, householdId },
        select: { type: true },
      });
      if (!category) throw new NotFoundException({ messageCode: 'BENEFIT_CATEGORY_NOT_FOUND' });
      if (category.type !== 'EXPENSE') {
        throw new BadRequestException({ messageCode: 'BENEFIT_PURCHASE_ONE_EXPENSE_CATEGORY' });
      }
      if (other) {
        const account = await tx.financialAccount.findFirst({
          where: { id: other.accountId, householdId },
          select: { kind: true, type: true, currency: true },
        });
        if (!account) throw new NotFoundException({ messageCode: 'BENEFIT_ACCOUNT_NOT_FOUND' });
        if (account.kind !== 'ASSET' || account.type === TYPE) {
          throw new BadRequestException({ messageCode: 'BENEFIT_OTHER_PAYMENT_KIND' });
        }
        if (account.currency !== card.currency) {
          throw new BadRequestException({ messageCode: 'BENEFIT_PAYMENT_CURRENCY', messageParams: { currency: card.currency } });
        }
      }
      return {
        householdId,
        kind: 'EXPENSE',
        description: input.description.trim(),
        date: input.date,
        idempotencyKey: key,
        actorId,
        postings: [
          { accountId: id, amount: cardDebit, currency: card.currency },
          ...(other ? [{ accountId: other.accountId, amount: negate(other.amount).toString(), currency: card.currency }] : []),
          { categoryId: input.categoryId, amount: toMoneyString(input.amount), currency: card.currency },
        ],
      };
    });
  }

  /** Returns value to the card, linked to the purchase. History is never rewritten. */
  async reverse(householdId: string, id: string, purchaseId: string, input: MovementInput, actorId?: string) {
    const card = await this.assertCard(householdId, id);
    assertPositive(input.amount);
    const same: ReplayShape = {
      kind: 'EXPENSE',
      digest: requestDigest('benefit-reversal', { ...input, cardId: id, purchaseId }),
      date: input.date,
      accountLines: [[id, input.amount]],
      reversalOfId: purchaseId,
      description: input.description?.trim() || undefined,
    };
    return this.writeOnce(householdId, input.idempotencyKey, same, async (tx, key) => {
      const original = await assertReversible(tx, householdId, id, purchaseId, input.amount, input.date, card.currency, true);
      return {
        householdId,
        kind: 'EXPENSE',
        description: input.description?.trim() || textOrCode('BENEFIT_REFUND_DESCRIPTION', { originalDescription: original.description }),
        date: input.date,
        idempotencyKey: key,
        reversalOfId: purchaseId,
        actorId,
        postings: [
          { accountId: id, amount: toMoneyString(input.amount), currency: card.currency },
          { categoryId: original.categoryId, amount: negate(input.amount).toString(), currency: card.currency },
        ],
      };
    });
  }

  /**
   * Writes a movement at most once per idempotency key. A repeated request
   * returns the first result; the same key with different data is a conflict.
   */
  private async writeOnce(
    householdId: string,
    idempotencyKey: string | undefined,
    shape: ReplayShape,
    build: (tx: Prisma.TransactionClient, key: string | undefined) => Promise<CreateTransactionInput>,
  ): Promise<{ id: string; replayed: boolean }> {
    // The column is globally unique: the household prefix keeps keys independent.
    const key = idempotencyKey ? `benefit:${householdId}:${idempotencyKey}` : undefined;

    const replay = async () => {
      if (!key) return null;
      const found = await this.prisma.transaction.findFirst({
        where: { householdId, idempotencyKey: key },
        include: { postings: true },
      });
      if (!found) return null;
      // Everything the request decides must match, or a changed retry would be lost silently.
      const lines = (list: Array<[string, string]>) =>
        list
          .map(([account, amount]) => `${account}:${toMoneyString(amount)}`)
          .sort()
          .join('|');
      const same =
        found.kind === shape.kind &&
        found.status !== 'CANCELLED' &&
        found.date.getTime() === shape.date.getTime() &&
        found.reversalOfId === (shape.reversalOfId ?? null) &&
        (shape.description === undefined || found.description === shape.description) &&
        (shape.categoryId === undefined || found.postings.some((p) => p.categoryId === shape.categoryId)) &&
        (shape.validUntil === undefined || (found.benefitValidUntil ? formatIso(found.benefitValidUntil) : null) === shape.validUntil) &&
        lines(shape.accountLines) === lines(found.postings.filter((p) => p.accountId).map((p) => [p.accountId!, p.amount.toString()])) &&
        (await sameRequest(this.prisma, householdId, found.id, shape.digest));
      if (!same) {
        throw new ConflictException({ messageCode: 'BENEFIT_FORM_ALREADY_RECORDED' });
      }
      return { id: found.id, replayed: true };
    };

    return idempotentWrite(replay, async () => {
      const id = await this.prisma.$transaction(async (tx) =>
        this.ledger.createTransaction({ ...(await build(tx, key)), requestDigest: shape.digest }, tx),
      );
      return { id, replayed: false };
    });
  }

  /** Cartão alimentação visível ao utilizador; oculto = 404 (ADR-0050). */
  async assertVisibleCard(householdId: string, id: string, viewer: Viewer): Promise<void> {
    const hidden = await hiddenAccountIds(this.prisma, householdId, viewer);
    // Both conditions on `id` live in one filter: a spread here would replace the requested id.
    const card = await this.prisma.financialAccount.findFirst({
      where: { householdId, type: TYPE, id: hidden.length ? { equals: id, notIn: hidden } : id },
      select: { id: true },
    });
    if (!card) throw new NotFoundException({ messageCode: 'BENEFIT_CARD_NOT_FOUND' });
  }

  /** A benefit card of THIS household (invariant I1); anything else is "not found". */
  private async assertCard(householdId: string, id: string, db: BenefitDb = this.prisma) {
    const card = await db.financialAccount.findFirst({
      where: { id, householdId, type: TYPE },
      select: { id: true, name: true, currency: true, openingBalance: true, extraIdentifiers: true, updatedAt: true },
    });
    if (!card) throw new NotFoundException({ messageCode: 'BENEFIT_CARD_NOT_FOUND' });
    return card;
  }
}
