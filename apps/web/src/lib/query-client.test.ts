// Financial audit FIN-049: a successful write refreshes what is on screen, whatever its key.
import { describe, expect, it, vi } from 'vitest';
import { MutationObserver, QueryObserver } from '@tanstack/react-query';
import { createQueryClient } from './query-client';

async function watch(client: ReturnType<typeof createQueryClient>, key: string) {
  const queryFn = vi.fn(() => Promise.resolve(key));
  const stop = new QueryObserver(client, { queryKey: [key], queryFn, staleTime: 30_000 }).subscribe(() => undefined);
  await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
  return { queryFn, stop };
}

const mutate = (client: ReturnType<typeof createQueryClient>, mutationFn: () => Promise<unknown>) =>
  new MutationObserver(client, { mutationFn }).mutate();

describe('createQueryClient', () => {
  it('asks the mounted queries again after a successful write, and marks the others stale', async () => {
    const client = createQueryClient();
    const panel = await watch(client, 'bill-settlement');
    client.setQueryData(['report-annual'], 'old');

    await mutate(client, () => Promise.resolve('ok'));

    await vi.waitFor(() => expect(panel.queryFn).toHaveBeenCalledTimes(2));
    expect(client.getQueryState(['report-annual'])?.isInvalidated).toBe(true);
    panel.stop();
  });

  it('leaves the queries alone after a failed write', async () => {
    const client = createQueryClient();
    client.setQueryData(['accounts'], 'old');

    await expect(mutate(client, () => Promise.reject(new Error('recusado')))).rejects.toThrow('recusado');

    expect(client.getQueryState(['accounts'])?.isInvalidated).toBe(false);
  });
});
