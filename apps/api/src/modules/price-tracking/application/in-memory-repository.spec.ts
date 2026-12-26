import { describe, expect, it } from 'vitest';
import { InMemoryPriceTrackingRepository } from './in-memory-repository';
import type { TrackedItem } from './ports';

const item = (overrides: Partial<TrackedItem> = {}): TrackedItem =>
  ({
    id: 'item-1',
    householdId: 'household-a',
    name: 'Ficticio',
    sourceUrl: 'https://exemplo.local/a',
    currency: 'EUR',
    ...overrides,
  }) as TrackedItem;

describe('InMemoryPriceTrackingRepository.updateItem', () => {
  it('ignores householdId and id in the patch, so an item cannot change owner (senior review L3-15)', async () => {
    const repo = new InMemoryPriceTrackingRepository();
    await repo.insertItem(item());
    await repo.updateItem('household-a', 'item-1', { name: 'Novo', householdId: 'household-b', id: 'item-2' } as Partial<TrackedItem>);
    expect(await repo.findItem('household-a', 'item-1')).toMatchObject({ id: 'item-1', householdId: 'household-a', name: 'Novo' });
    expect(await repo.findItem('household-b', 'item-1')).toBeNull();
  });
});
