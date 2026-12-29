import { describe, expect, it, vi, type Mock } from 'vitest';
import { MailProviderError, collectMessageIds, type MailProvider, type MailIdPage } from './mail-provider';

/** A fake provider serving fixed pages keyed by the page token it receives. */
type FakeProvider = Pick<MailProvider, 'listMessageIds'> & {
  mock: Mock<(input: { pageToken: string | null; pageSize: number }) => Promise<MailIdPage>>;
};

const fakeProvider = (pages: Record<string, { ids: string[]; next: string | null }>): FakeProvider => {
  const mock = vi.fn((input: { pageToken: string | null; pageSize: number }): Promise<MailIdPage> => {
    const page = pages[input.pageToken ?? 'first'];
    if (!page) {
      return Promise.reject(new Error('unknown page in fake provider'));
    }
    return Promise.resolve({ ids: page.ids, nextPageToken: page.next });
  });
  return { listMessageIds: mock, mock };
};

describe('collectMessageIds (ADR-0055, points 2 and 4)', () => {
  it('follows page tokens until the provider has no more pages', async () => {
    const provider = fakeProvider({
      first: { ids: ['m1', 'm2'], next: 'p2' },
      p2: { ids: ['m3'], next: null },
    });

    const collected = await collectMessageIds(provider, { maxMessages: 100, pageSize: 2 });

    expect(collected).toEqual(['m1', 'm2', 'm3']);
    expect(provider.mock).toHaveBeenCalledTimes(2);
  });

  it('stops at maxMessages and never returns more than asked', async () => {
    const provider = fakeProvider({
      first: { ids: ['m1', 'm2'], next: 'p2' },
      p2: { ids: ['m3', 'm4'], next: null },
    });

    const collected = await collectMessageIds(provider, { maxMessages: 3, pageSize: 2 });

    expect(collected).toEqual(['m1', 'm2', 'm3']);
    expect(provider.mock).toHaveBeenCalledTimes(2);
  });

  it('keeps one occurrence when the same message appears on two pages', async () => {
    const provider = fakeProvider({
      first: { ids: ['m1', 'm2'], next: 'p2' },
      p2: { ids: ['m2', 'm3'], next: null },
    });

    const collected = await collectMessageIds(provider, { maxMessages: 100, pageSize: 2 });

    expect(collected).toEqual(['m1', 'm2', 'm3']);
  });

  it('returns an empty list when the first page is empty and has no next page', async () => {
    const provider = fakeProvider({ first: { ids: [], next: null } });

    await expect(collectMessageIds(provider, { maxMessages: 10, pageSize: 50 })).resolves.toEqual([]);
  });

  it('fails explicitly when the provider repeats a page token, instead of looping forever', async () => {
    const provider = fakeProvider({
      first: { ids: ['m1'], next: 'p2' },
      p2: { ids: ['m2'], next: 'p2' },
    });

    await expect(collectMessageIds(provider, { maxMessages: 100, pageSize: 1 })).rejects.toThrow(MailProviderError);
  });

  it('lets provider errors propagate without swallowing them', async () => {
    const provider = {
      listMessageIds: vi.fn().mockRejectedValue(new Error('provider unavailable')),
    };

    await expect(collectMessageIds(provider, { maxMessages: 10, pageSize: 10 })).rejects.toThrow('provider unavailable');
  });

  it.each([
    { maxMessages: 0, pageSize: 10 },
    { maxMessages: 1.5, pageSize: 10 },
    { maxMessages: 10, pageSize: 0 },
    { maxMessages: 10, pageSize: 501 },
    { maxMessages: 10, pageSize: 2.5 },
  ])('rejects invalid options %o before calling the provider', async (options) => {
    const provider = fakeProvider({ first: { ids: ['m1'], next: null } });

    await expect(collectMessageIds(provider, options)).rejects.toThrow(MailProviderError);
    expect(provider.mock).not.toHaveBeenCalled();
  });
});
