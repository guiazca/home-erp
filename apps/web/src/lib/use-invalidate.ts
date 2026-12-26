import { useQueryClient, type QueryKey } from '@tanstack/react-query';

/** After a write: marks as stale every read the write can alter. Each key also covers the longer keys it starts. */
export function useInvalidate(keys: QueryKey[]) {
  const queryClient = useQueryClient();
  return () => {
    for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
  };
}
