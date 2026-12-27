import type {
  AlertRecord,
  CheckCandidate,
  NewAlert,
  NewObservation,
  PriceTrackingRepository,
  ReportContext,
  TrackedItem,
  TrackedItemPatch,
} from './ports';

/** Reference implementation for tests. Keeps the household filter on every read. */
export class InMemoryPriceTrackingRepository implements PriceTrackingRepository {
  readonly items = new Map<string, TrackedItem>();
  readonly observations: NewObservation[] = [];
  readonly alerts: AlertRecord[] = [];
  readonly reports = new Map<string, ReportContext>();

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

  insertObservation(observation: NewObservation): Promise<void> {
    this.observations.push(observation);
    return Promise.resolve();
  }

  insertReportedObservation(observation: NewObservation, context: ReportContext): Promise<void> {
    this.reports.set(observation.id, context);
    return this.insertObservation(observation);
  }

  findObservationByKey(householdId: string, idempotencyKey: string): Promise<NewObservation | null> {
    const found = this.observations.find((o) => o.householdId === householdId && this.reports.get(o.id)?.idempotencyKey === idempotencyKey);
    return Promise.resolve(found ?? null);
  }

  listObservations(householdId: string, itemId: string): Promise<NewObservation[]> {
    return Promise.resolve(
      this.observations
        .filter((o) => o.householdId === householdId && o.itemId === itemId)
        .sort((a, b) => a.checkedAt.getTime() - b.checkedAt.getTime()),
    );
  }

  insertAlert(alert: NewAlert): Promise<void> {
    this.alerts.push({ ...alert, reason: 'TARGET_REACHED', readAt: null });
    return Promise.resolve();
  }

  listAlerts(householdId: string): Promise<AlertRecord[]> {
    return Promise.resolve(
      this.alerts.filter((a) => a.householdId === householdId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    );
  }

  markAlertRead(householdId: string, alertId: string, readAt: Date): Promise<boolean> {
    const alert = this.alerts.find((a) => a.id === alertId && a.householdId === householdId);
    if (!alert) return Promise.resolve(false);
    alert.readAt ??= readAt;
    return Promise.resolve(true);
  }
}
