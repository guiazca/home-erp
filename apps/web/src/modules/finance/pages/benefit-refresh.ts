import { useInvalidate } from '../../../lib/use-invalidate';
import { queryKeys } from '../../../lib/query-keys';

/** Everything a movement or a change of a benefit card can alter. */
export const useBenefitRefresh = () =>
  useInvalidate([
    queryKeys.benefitCards.all,
    queryKeys.benefitMovements.all,
    queryKeys.benefitReversible.all,
    queryKeys.benefitTopUpMatches.all,
    queryKeys.benefitReport.all,
    queryKeys.accounts.all,
    queryKeys.dashboard.all,
    queryKeys.transactions.all,
    queryKeys.categories.all,
    queryKeys.calendar.all,
    queryKeys.budget.all,
  ]);
