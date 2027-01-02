import { addDays, formatIso, startOfMonth } from '../../../shared/dates';
import type { AlertCollectContext, AlertDraft, AlertSource } from '../../../platform/alerts/alert-source';
import { hiddenAccountIds, SHARED_ONLY_VIEW } from '../../../platform/visibility/holder-visibility';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { CalendarService } from '../calendar/calendar.service';
import { financeAlertDrafts, REVIEW_KINDS_FOR_ALERTS } from './finance-alert-drafts';
import { investmentAlertDrafts, INVESTMENT_ALERT_DAYS } from './investment-alert-drafts';
import { budgetAlertDrafts } from './budget-alert-drafts';
import type { BudgetsService } from '../budgets/budgets.service';

/** Money questions that are still open, or postponed until now, and were raised in the last 30 days. */
const REVIEW_AGE_DAYS = 30;

/**
 * Finance's alert source. It reads what the finance module already computes (the calendar, the contracts,
 * the review items) and hands the platform the alerts that are true now. Only the shared view is used: an
 * alert goes to the whole household, so a hidden holder's money never appears in it (ADR-0050).
 */
export class FinanceAlertSource implements AlertSource {
  readonly app = 'finance';

  constructor(
    private readonly prisma: Pick<
      PrismaService,
      'contract' | 'reviewItem' | 'posting' | 'financialAccount' | 'cardStatement' | 'investmentAsset'
    >,
    private readonly calendar: Pick<CalendarService, 'events'>,
    private readonly budgets: Pick<BudgetsService, 'status'>,
  ) {}

  async collect(ctx: AlertCollectContext): Promise<AlertDraft[]> {
    const { householdId, today, now } = ctx;
    const from = addDays(today, -90);
    const to = addDays(today, 30);
    const [{ events }, contracts, reviews, investments, budget] = await Promise.all([
      this.calendar.events(householdId, { from, to }, now, SHARED_ONLY_VIEW),
      this.prisma.contract.findMany({ where: { householdId, isActive: true }, select: { id: true, name: true } }),
      this.openReviews(householdId, today, now),
      this.prisma.investmentAsset.findMany({
        where: {
          householdId,
          status: 'ACTIVE',
          maturityDate: { gte: today, lte: addDays(today, INVESTMENT_ALERT_DAYS) },
        },
        select: { id: true, name: true, maturityDate: true },
      }),
      // The month in progress only: last month's limits are no longer a warning.
      this.budgets.status(householdId, startOfMonth(today), SHARED_ONLY_VIEW),
    ]);
    const statementIds = events.filter((e) => e.source === 'CARD_STATEMENT').map((e) => e.id.slice(e.id.indexOf(':') + 1));
    const statements = statementIds.length
      ? await this.prisma.cardStatement.findMany({
          where: { id: { in: statementIds }, card: { householdId } },
          select: { id: true, card: { select: { name: true } } },
        })
      : [];
    return [
      ...financeAlertDrafts({
        events,
        cardNames: new Map(statements.map((s) => [s.id, s.card.name])),
        contractNames: new Map(contracts.map((c) => [c.id, c.name])),
        reviews,
        today,
      }),
      ...investmentAlertDrafts(
        investments.map((i) => ({ id: i.id, name: i.name, maturityDate: i.maturityDate as Date })),
        today,
      ),
      ...budgetAlertDrafts(budget.byCurrency, formatIso(startOfMonth(today))),
    ];
  }

  /** Items the shared view may see, of the money kinds, open or postponed until now, raised lately. */
  private async openReviews(householdId: string, today: Date, now: Date) {
    const hiddenAccounts = await hiddenAccountIds(this.prisma, householdId, SHARED_ONLY_VIEW);
    const hiddenTx = hiddenAccounts.length
      ? (
          await this.prisma.posting.findMany({
            where: { accountId: { in: hiddenAccounts }, transaction: { householdId } },
            select: { transactionId: true },
            distinct: ['transactionId'],
          })
        ).map((p) => p.transactionId)
      : [];
    const rows = await this.prisma.reviewItem.findMany({
      where: {
        householdId,
        kind: { in: [...REVIEW_KINDS_FOR_ALERTS] },
        severity: { in: ['MEDIUM', 'HIGH'] },
        createdAt: { gte: new Date(now.getTime() - REVIEW_AGE_DAYS * 86_400_000) },
        OR: [{ status: 'OPEN' }, { status: 'SNOOZED', snoozedUntil: { lte: today } }],
        AND: [
          { OR: [{ subjectId: null }, { subjectType: { notIn: ['FinancialAccount'] } }, { subjectId: { notIn: hiddenAccounts } }] },
          { OR: [{ subjectId: null }, { subjectType: { notIn: ['Transaction'] } }, { subjectId: { notIn: hiddenTx } }] },
        ],
      },
      select: { id: true, title: true },
    });
    return rows;
  }
}
