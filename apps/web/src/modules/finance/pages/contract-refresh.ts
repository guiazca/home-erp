import { useInvalidate } from '../../../lib/use-invalidate';
import { queryKeys } from '../../../lib/query-keys';

/** Everything a change of a contract, a supplier or a bill payment can alter. */
export const useContractRefresh = () =>
  useInvalidate([
    queryKeys.contracts.all,
    queryKeys.providers.all,
    queryKeys.contractBills.all,
    queryKeys.contractAudit.all,
    queryKeys.contractHistory.all,
    queryKeys.providerHistory.all,
    queryKeys.inbox.all,
    queryKeys.inboxCounts.all,
    queryKeys.budget.all,
  ]);
