import { MutationCache, QueryClient, type DefaultOptions } from '@tanstack/react-query';

/**
 * The query client of the app. A write can change what any screen shows (a movement moves
 * balances, budget, statements, reports, the inbox), so after one succeeds every query is marked
 * stale: the mounted ones are asked again at once and the rest when next shown. One rule in one
 * place, instead of a list of keys per screen that falls behind (financial audit, FIN-049).
 */
export function createQueryClient(defaultOptions?: DefaultOptions): QueryClient {
  const client: QueryClient = new QueryClient({
    defaultOptions,
    mutationCache: new MutationCache({
      onSuccess: () => {
        void client.invalidateQueries();
      },
    }),
  });
  return client;
}
