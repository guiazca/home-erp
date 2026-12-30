import type { Availability, StoreState } from '../extraction';

/** Paused items are kept and shown, but never checked by a job (ADR-0053). */
export type TrackedItemStatus = 'ACTIVE' | 'PAUSED';

export type TrackedItem = {
  id: string;
  householdId: string;
  sourceUrl: string;
  storeKey: string;
  name: string | null;
  imageUrl: string | null;
  currency: string | null;
  lastPrice: string | null;
  availability: Availability;
  targetPrice: string | null;
  targetCurrency: string | null;
  lastCheckedAt: Date | null;
  lastFailureReason: string | null;
  status: TrackedItemStatus;
  createdAt: Date;
};

export type CheckCandidate = { id: string; lastCheckedAt: Date | null; status: 'ACTIVE' | 'PAUSED' };

export type NewObservation = {
  id: string;
  householdId: string;
  itemId: string;
  price: string;
  currency: string;
  availability: Availability;
  checkedAt: Date;
  /** fetch: read by the system. ai: reported by an AI client through the MCP (ADR-0056). */
  origin: 'fetch' | 'ai';
};

/** Who reported a price, and the key that makes a repeated report safe. */
export type ReportContext = { actorId: string; idempotencyKey: string | null };

/** Why an alert was raised: the price reached the target, or it went down. */
export type AlertReason = 'TARGET_REACHED' | 'PRICE_DROP';

export type NewAlert = {
  id: string;
  householdId: string;
  itemId: string;
  reason: AlertReason;
  price: string;
  currency: string;
  createdAt: Date;
};

/**
 * Persistence port. Every method takes the household explicitly and must filter by it.
 * Implementations never return a row that belongs to another household.
 */
/** Fields an update may change. The owner (householdId) and the identifier (id) never change. */
export type TrackedItemPatch = Omit<Partial<TrackedItem>, 'id' | 'householdId'>;

/** What an AI-reported price changes besides the history: the item's last price and its alerts (ADR-0062). */
export type ReportedEffects = { patch: TrackedItemPatch; alerts: NewAlert[] };

/** An alert as stored. `readAt` is null until the household marks it as read. */
export type AlertRecord = NewAlert & { readAt: Date | null };

export interface PriceTrackingRepository {
  listItems(householdId: string): Promise<TrackedItem[]>;
  /** Only what the due-check rule needs: id, last check and status. Household-filtered. */
  listCheckCandidates(householdId: string): Promise<CheckCandidate[]>;
  findItem(householdId: string, itemId: string): Promise<TrackedItem | null>;
  findItemBySourceUrl(householdId: string, sourceUrl: string): Promise<TrackedItem | null>;
  /** Stores the item and, when given, its first observation in one atomic write (L03-12). */
  insertItem(item: TrackedItem, firstObservation?: NewObservation): Promise<void>;
  updateItem(householdId: string, itemId: string, patch: TrackedItemPatch): Promise<void>;
  /**
   * Removes the item with its observations and alerts (the database cascades them).
   * True when the household owned the item and it was removed.
   */
  deleteItem(householdId: string, itemId: string): Promise<boolean>;
  insertObservation(observation: NewObservation): Promise<void>;
  /** Stores a price read from the store and applies its effects in the same atomic write. */
  insertFetchedObservation(observation: NewObservation, effects: ReportedEffects): Promise<void>;
  /**
   * Stores a price reported by an AI client with its audit event, and applies its effects
   * (the last price and any alerts, ADR-0062) in the same atomic write.
   */
  insertReportedObservation(observation: NewObservation, context: ReportContext, effects: ReportedEffects): Promise<void>;
  findObservationByKey(householdId: string, idempotencyKey: string): Promise<NewObservation | null>;
  /** The newest `limit`, returned oldest first. Empty when the item does not belong to the household. */
  listObservations(householdId: string, itemId: string, limit?: number): Promise<NewObservation[]>;
  insertAlert(alert: NewAlert): Promise<void>;
  /** Newest first, at most `limit`. Only the household's alerts. */
  listAlerts(householdId: string, limit?: number): Promise<AlertRecord[]>;
  findAlert(householdId: string, alertId: string): Promise<AlertRecord | null>;
  /** Sets readAt only when it is still null. True when the household owns the alert. */
  markAlertRead(householdId: string, alertId: string, readAt: Date): Promise<boolean>;
  /** State of one store for one household (ADR-0053 §11). Null while the store was never limited. */
  findStoreState(householdId: string, storeId: string): Promise<StoreState | null>;
  saveStoreState(householdId: string, storeId: string, state: StoreState): Promise<void>;
}
