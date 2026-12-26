import { useInvalidate } from '../../../lib/use-invalidate';

/** Everything a change of a contract, a supplier or a bill payment can alter. */
export const useContractRefresh = () =>
  useInvalidate([
    ['contracts'],
    ['providers'],
    ['contract-bills'],
    ['contract-audit'],
    ['contract-history'],
    ['provider-history'],
    ['inbox'],
    ['inbox-counts'],
    ['budget'],
  ]);
