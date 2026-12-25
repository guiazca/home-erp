import type { NewAlert, NewObservation, PriceTrackingRepository, TrackedItem } from './ports';

/** Reference implementation for tests. Keeps the household filter on every read. */
export class InMemoryPriceTrackingRepository implements PriceTrackingRepository {
  readonly items = new Map<string, TrackedItem>();
  readonly observations: NewObservation[] = [];
  readonly alerts: NewAlert[] = [];

  listItems(householdId: string): Promise<TrackedItem[]> {
    return Promise.resolve([...this.items.values()].filter((i) => i.householdId === householdId));
  }

  findItem(householdId: string, itemId: string): Promise<TrackedItem | null> {
    const item = this.items.get(itemId);
    return Promise.resolve(item && item.householdId === householdId ? item : null);
  }

  findItemBySourceUrl(householdId: string, sourceUrl: string): Promise<TrackedItem | null> {
    const item = [...this.items.values()].find((i) => i.householdId === householdId && i.sourceUrl === sourceUrl);
    return Promise.resolve(item ?? null);
  }

  insertItem(item: TrackedItem): Promise<void> {
    this.items.set(item.id, { ...item });
    return Promise.resolve();
  }

  updateItem(householdId: string, itemId: string, patch: Partial<TrackedItem>): Promise<void> {
    const item = this.items.get(itemId);
    if (item && item.householdId === householdId) this.items.set(itemId, { ...item, ...patch });
    return Promise.resolve();
  }

  insertObservation(observation: NewObservation): Promise<void> {
    this.observations.push(observation);
    return Promise.resolve();
  }

  listObservations(householdId: string, itemId: string): Promise<NewObservation[]> {
    return Promise.resolve(
      this.observations
        .filter((o) => o.householdId === householdId && o.itemId === itemId)
        .sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime()),
    );
  }

  insertAlert(alert: NewAlert): Promise<void> {
    this.alerts.push(alert);
    return Promise.resolve();
  }
}
