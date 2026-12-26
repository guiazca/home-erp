import { describe, expect, it, vi } from 'vitest';
import { DashboardService } from './dashboard.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { CalendarService } from '../calendar/calendar.service';
import type { AccountsService } from '../accounts/accounts.service';
import type { ReportsService } from '../reports/reports.service';

vi.mock('../../../platform/visibility/holder-visibility', () => ({
  hiddenAccountIds: vi.fn(() => Promise.resolve([])),
  visibleAccountsWhere: vi.fn(() => undefined),
}));

/**
 * An account opened after a month, but with movements already on or before that month's
 * cut-off, is part of the balance: the reports and the account list count it (FIN-09).
 */
describe('balance trend includes accounts with movements before their opening date (FIN-09)', () => {
  it('counts an account opened later when it already had movements by the cut-off', async () => {
    const CHECKING = 'acc-moved';
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'UTC' })) },
      financialAccount: {
        findMany: vi.fn(({ where }: { where: { status?: string } }) =>
          // No closed account in this household.
          Promise.resolve(
            where.status === 'CLOSED'
              ? []
              : [
                  // Opened on 20 Dec, but with imported history from October: must count for October.
                  { id: CHECKING, currency: 'EUR', openingBalance: { toString: () => '0' }, openingBalanceDate: new Date('2026-12-20') },
                ],
          ),
        ),
      },
      posting: {
        groupBy: vi.fn(() => Promise.resolve([{ accountId: CHECKING, currency: 'EUR', _sum: { amount: { toString: () => '150' } } }])),
      },
    };
    const service = new DashboardService(
      prisma as unknown as PrismaService,
      {} as AccountsService,
      {} as CalendarService,
      {} as ReportsService,
    );

    const trend = (await (service as unknown as { balanceTrend: (...a: unknown[]) => Promise<unknown[]> }).balanceTrend(
      'H',
      new Date('2026-12-01T00:00:00.000Z'),
      { role: 'OWNER', personId: null },
    )) as Array<{ month: string; byCurrency: Array<{ currency: string; balance: string }> }>;

    // Six months ending in December: October is two months back and its cut-off is 31 Oct.
    const october = trend.find((m) => m.month === '2026-10');
    expect(october?.byCurrency).toEqual([{ currency: 'EUR', balance: '150.000000' }]);
  });
});
