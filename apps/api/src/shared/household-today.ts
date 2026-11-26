import { todayIn } from './today';

/** The one capability needed from the database client. */
interface HouseholdReader {
  household: {
    findUniqueOrThrow(args: { where: { id: string }; select: { timezone: true } }): PromiseLike<{ timezone: string }>;
  };
}

/**
 * "Today" for a household: the civil date in its time zone, as the UTC-midnight
 * Date used for date-only values. Use it wherever the date of the day matters;
 * `new Date()` is only for instants (sessions, audit timestamps).
 */
export async function householdToday(db: HouseholdReader, householdId: string, now: Date = new Date()): Promise<Date> {
  const { timezone } = await db.household.findUniqueOrThrow({ where: { id: householdId }, select: { timezone: true } });
  return todayIn(timezone, now);
}
