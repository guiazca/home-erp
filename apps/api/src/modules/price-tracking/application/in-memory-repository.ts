import type { StoreState } from '../extraction';
import type {
  AlertRecord,
  CheckCandidate,
  NewAlert,
  NewObservation,
  PriceTrackingRepository,
  ReportContext,
  ReportedEffects,
  TrackedItem,
  TrackedItemPatch,
} from './ports';

/** Keeps only the rows that pass, in place, so the arrays the tests hold stay the same objects. */
function keepWhere<T>(rows: T[], keep: (row: T) => boolean): void {
  const kept = rows.filter(keep);
  rows.length = 0;
  rows.push(...kept);
}

/** Reference implementation for tests. Keeps the household filter on every read. */
export class InMemoryPriceTrackingRepository implements PriceTrackingRepository {
  readonly items = new Map<string, TrackedItem>();
  readonly observations: NewObservation[] = [];
  readonly alerts: AlertRecord[] = [];
  readonly reports = new Map<string, ReportContext>();
  readonly storeStates = new Map<string, StoreState>();

  listItems(householdId: string): Promise<TrackedItem[]> {
    return Promise.resolve([...this.items.values()].filter((i) => i.householdId === householdId));
  }

  listCheckCandidates(householdId: string): Promise<CheckCandidate[]> {
    // The reference store has no pause, so every item is active here.
    return Promise.resolve(
      [...this.items.values()]
        .filter((i) => i.householdId === householdId)
        .map((i) => ({ id: i.id, lastCheckedAt: i.lastCheckedAt, status: 'ACTIVE' as const })),
    );
  }

  findItem(householdId: string, itemId: string): Promise<TrackedItem | null> {
    const item = this.items.get(itemId);
    return Promise.resolve(item && item.householdId === householdId ? item : null);
  }

  findItemBySourceUrl(householdId: string, sourceUrl: string): Promise<TrackedItem | null> {
    const item = [...this.items.values()].find((i) => i.householdId === householdId && i.sourceUrl === sourceUrl);
    return Promise.resolve(item ?? null);
  }

  insertItem(item: TrackedItem, firstObservation?: NewObservation): Promise<void> {
    // Same unique index as the database: one item per household and address.
    if ([...this.items.values()].some((i) => i.householdId === item.householdId && i.sourceUrl === item.sourceUrl)) {
      return Promise.reject(Object.assign(new Error('duplicate source URL'), { code: 'P2002' }));
    }
    this.items.set(item.id, { ...item });
    if (firstObservation) this.observations.push(firstObservation);
    return Promise.resolve();
  }

  updateItem(householdId: string, itemId: string, patch: TrackedItemPatch): Promise<void> {
    const item = this.items.get(itemId);
    // Owner and id are kept even if a caller passes them anyway (senior review L3-15).
    if (item && item.householdId === householdId) this.items.set(itemId, { ...item, ...patch, id: item.id, householdId: item.householdId });
    return Promise.resolve();
  }

  deleteItem(householdId: string, itemId: string): Promise<boolean> {
    const item = this.items.get(itemId);
    if (!item || item.householdId !== householdId) return Promise.resolve(false);
    this.items.delete(itemId);
    // Same cascade as the database: history and alerts of the item go with it.
    keepWhere(this.observations, (o) => o.itemId !== itemId);
    keepWhere(this.alerts, (a) => a.itemId !== itemId);
    return Promise.resolve(true);
  }

  insertObservation(observation: NewObservation): Promise<void> {
    this.observations.push(observation);
    return Promise.resolve();
  }

  async insertFetchedObservation(observation: NewObservation, effects: ReportedEffects): Promise<void> {
    await this.insertObservation(observation);
    await this.updateItem(observation.householdId, observation.itemId, effects.patch);
    for (const alert of effects.alerts) await this.insertAlert(alert);
  }

  async insertReportedObservation(observation: NewObservation, context: ReportContext, effects: ReportedEffects): Promise<void> {
    this.reports.set(observation.id, context);
    await this.insertObservation(observation);
    await this.updateItem(observation.householdId, observation.itemId, effects.patch);
    for (const alert of effects.alerts) await this.insertAlert(alert);
  }

  findObservationByKey(householdId: string, idempotencyKey: string): Promise<NewObservation | null> {
    const found = this.observations.find((o) => o.householdId === householdId && this.reports.get(o.id)?.idempotencyKey === idempotencyKey);
    return Promise.resolve(found ?? null);
  }

  listObservations(householdId: string, itemId: string, limit = Infinity): Promise<NewObservation[]> {
    return Promise.resolve(
      this.observations
        .filter((o) => o.householdId === householdId && o.itemId === itemId)
        .sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime())
        .slice(-limit),
    );
  }

  insertAlert(alert: NewAlert): Promise<void> {
    this.alerts.push({ ...alert, readAt: null });
    return Promise.resolve();
  }

  listAlerts(householdId: string, limit = Infinity): Promise<AlertRecord[]> {
    return Promise.resolve(
      this.alerts
        .filter((a) => a.householdId === householdId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit),
    );
  }

  findAlert(householdId: string, alertId: string): Promise<AlertRecord | null> {
    return Promise.resolve(this.alerts.find((a) => a.id === alertId && a.householdId === householdId) ?? null);
  }

  markAlertRead(householdId: string, alertId: string, readAt: Date): Promise<boolean> {
    const alert = this.alerts.find((a) => a.id === alertId && a.householdId === householdId);
    if (!alert) return Promise.resolve(false);
    alert.readAt ??= readAt;
    return Promise.resolve(true);
  }

  findStoreState(householdId: string, storeId: string): Promise<StoreState | null> {
    return Promise.resolve(this.storeStates.get(`${householdId}|${storeId}`) ?? null);
  }

  saveStoreState(householdId: string, storeId: string, state: StoreState): Promise<void> {
    this.storeStates.set(`${householdId}|${storeId}`, state);
    return Promise.resolve();
  }
}
