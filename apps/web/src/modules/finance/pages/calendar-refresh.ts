import { useInvalidate } from '../../../lib/use-invalidate';

/** Every read of the calendar: the month, the upcoming list and the projection. */
export const useCalendarRefresh = () => useInvalidate([['calendar']]);
