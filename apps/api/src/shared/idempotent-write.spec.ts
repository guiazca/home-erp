import { describe, expect, it, vi } from 'vitest';
import { idempotentWrite } from './idempotent-write';

describe('idempotentWrite', () => {
  it('returns the earlier result without writing again', async () => {
    const write = vi.fn(() => Promise.resolve('new'));
    const result = await idempotentWrite(
      () => Promise.resolve('previous'),
      write,
    );
    expect(result).toBe('previous');
    expect(write).not.toHaveBeenCalled();
  });

  it('writes when there is no earlier result', async () => {
    const result = await idempotentWrite(() => Promise.resolve(null), () => Promise.resolve('new'));
    expect(result).toBe('new');
  });

  it('returns the winner of a race when the write fails', async () => {
    const replay = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('winner');
    const result = await idempotentWrite(replay, () => Promise.reject(new Error('lost the race')));
    expect(result).toBe('winner');
    expect(replay).toHaveBeenCalledTimes(2);
  });

  it('rethrows the write error when nobody else wrote', async () => {
    const replay = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
    await expect(idempotentWrite(replay, () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });

  it('retries only the errors the caller names', async () => {
    const replay = vi.fn<() => Promise<string | null>>().mockResolvedValue(null);
    await expect(
      idempotentWrite(replay, () => Promise.reject(new Error('other')), {
        isRace: (error) => error instanceof Error && error.message === 'race',
      }),
    ).rejects.toThrow('other');
    expect(replay).toHaveBeenCalledTimes(1);
  });
});
