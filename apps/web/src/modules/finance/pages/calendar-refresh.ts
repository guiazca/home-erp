import { useInvalidate } from '../../../lib/use-invalidate';
import { queryKeys } from '../../../lib/query-keys';

/** Every read of the calendar: the month, the upcoming list and the projection. */
export const useCalendarRefresh = () => useInvalidate([queryKeys.calendar.all]);
