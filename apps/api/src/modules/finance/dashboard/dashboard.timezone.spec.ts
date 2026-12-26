import { describe, expect, it, vi } from 'vitest';
import { DashboardService } from './dashboard.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { CalendarService } from '../calendar/calendar.service';
import type { AccountsService } from '../accounts/accounts.service';
import type { ReportsService } from '../reports/reports.service';

vi.mock('../../../platform/visibility/holder-visibility', () => ({
  hiddenAccountIds: vi.fn(() => Promise.resolve([])),
}));

/**
 * The dashboard's "today" is the household's civil date, held as midnight UTC. The calendar
 * applies the household's timezone to the instant it receives, so it must receive the real
 * instant: otherwise, west of UTC, "today" is yesterday (FIN-08).
 */
describe('dashboard upcoming commitments use the real instant for "today" (FIN-08)', () => {
  it('passes the actual instant to the calendar, not the civil midnight', async () => {
    const events = vi.fn((..._args: unknown[]) => Promise.resolve({ events: [] }));
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'America/Sao_Paulo' })) },
    } as unknown as PrismaService;
    const service = new DashboardService(prisma, {} as AccountsService, { events } as unknown as CalendarService, {} as ReportsService);

    // 2 a.m. UTC on 10 Dec is 23:00 on 9 Dec in São Paulo: the household's today is still 9 Dec.
    const instant = new Date('2026-12-10T02:00:00.000Z');
    const civilToday = new Date('2026-12-10T00:00:00.000Z');
    await (service as unknown as { upcomingCommitments: (...a: unknown[]) => Promise<unknown> }).upcomingCommitments(
      'H',
      civilToday,
      { role: 'OWNER', personId: null },
      instant,
    );

    const passedNow = events.mock.calls[0]?.[2] as Date;
    expect(passedNow.getTime()).toBe(instant.getTime());
  });
});
