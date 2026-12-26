import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api';

/**
 * One cursor-paged history («Mostrar mais»), shared by the provider and the contract histories
 * (WEB-05-07: the same pattern was written twice and had already diverged).
 */
export function usePagedHistory<T>(queryKey: readonly unknown[], path: string) {
  return useInfiniteQuery({
    queryKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<{ items: T[]; nextCursor: string | null }>(pageParam ? `${path}?cursor=${encodeURIComponent(pageParam)}` : path),
    getNextPageParam: (last) => last.nextCursor,
  });
}
