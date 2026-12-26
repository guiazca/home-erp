import { useInvalidate } from '../../../lib/use-invalidate';

/** Everything a movement or a change of a benefit card can alter. */
export const useBenefitRefresh = () =>
  useInvalidate([
    ['benefit-cards'],
    ['benefit-movements'],
    ['benefit-reversible'],
    ['benefit-top-up-matches'],
    ['benefit-report'],
    ['accounts'],
    ['dashboard'],
    ['transactions'],
    ['categories'],
    ['calendar'],
    ['budget'],
  ]);
