import { describe, expect, it, vi } from 'vitest';
import { CalendarService } from './calendar.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const EVENT = '00000000-0000-4000-8000-0000000000e1';
const NOMINAL = new Date('2027-06-30T00:00:00Z');

/** A monthly event that covers June 2027, with an optional existing override for that day. */
function service(previous: { id: string; status: string | null; movedTo: Date | null } | null) {
  const upsert = vi.fn(() => Promise.resolve({}));
  const del = vi.fn(() => Promise.resolve({}));
  const audit = vi.fn(() => Promise.resolve({}));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    calendarEvent: {
      findFirst: vi.fn(() =>
        Promise.resolve({ id: EVENT, householdId: H, startDate: new Date('2027-01-30T00:00:00Z'), frequency: 'MONTHLY', endDate: null }),
      ),
    },
    calendarEventOverride: { findUnique: vi.fn(() => Promise.resolve(previous)), upsert, delete: del },
    auditEvent: { create: audit },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => Promise<unknown>) => Promise.resolve(fn(tx)) };
  return { service: new CalendarService(prisma as unknown as PrismaService), upsert, del, audit };
}

describe('setOccurrence back to open (senior review, 01b FIN-34)', () => {
  it('removes the override when the occurrence goes back to open with no move, instead of leaving an empty one', async () => {
    const { service: s, upsert, del } = service({ id: 'ov-1', status: 'PAID', movedTo: null });

    await s.setOccurrence(H, EVENT, NOMINAL, { status: null, movedTo: null }, 'actor');

    expect(upsert).not.toHaveBeenCalled();
    expect(del).toHaveBeenCalledWith({ where: { id: 'ov-1' } });
  });

  it('writes nothing when the occurrence was already open and stays open', async () => {
    const { service: s, upsert, del, audit } = service(null);

    await s.setOccurrence(H, EVENT, NOMINAL, { status: null, movedTo: null }, 'actor');

    expect(upsert).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
