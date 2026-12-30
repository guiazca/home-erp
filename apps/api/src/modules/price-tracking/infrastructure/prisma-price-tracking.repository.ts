import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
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
} from '../application/ports';
import type { Availability, StoreImpediment, StoreState, StoreStatus } from '../extraction';
import { auditStamp } from '../../../platform/audit/audit-event';

type ItemRow = {
  id: string;
  householdId: string;
  sourceUrl: string;
  storeKey: string;
  name: string | null;
  imageUrl: string | null;
  currency: string | null;
  lastPrice: Prisma.Decimal | null;
  availability: Availability;
  targetPrice: Prisma.Decimal | null;
  targetCurrency: string | null;
  lastCheckedAt: Date | null;
  lastFailureReason: string | null;
  status: 'ACTIVE' | 'PAUSED';
  createdAt: Date;
};

function toItem(row: ItemRow): TrackedItem {
  return {
    id: row.id,
    householdId: row.householdId,
    sourceUrl: row.sourceUrl,
    storeKey: row.storeKey,
    name: row.name,
    imageUrl: row.imageUrl,
    currency: row.currency,
    lastPrice: row.lastPrice?.toString() ?? null,
    availability: row.availability,
    targetPrice: row.targetPrice?.toString() ?? null,
    targetCurrency: row.targetCurrency,
    lastCheckedAt: row.lastCheckedAt,
    lastFailureReason: row.lastFailureReason,
    status: row.status,
    createdAt: row.createdAt,
  };
}

type ObservationRow = Omit<NewObservation, 'price' | 'origin'> & { price: Prisma.Decimal; origin: 'FETCH' | 'AI' };

function toObservation(row: ObservationRow): NewObservation {
  return {
    id: row.id,
    householdId: row.householdId,
    itemId: row.itemId,
    price: row.price.toString(),
    currency: row.currency,
    availability: row.availability,
    checkedAt: row.checkedAt,
    origin: row.origin === 'AI' ? 'ai' : 'fetch',
  };
}

const observationData = (observation: NewObservation) => ({
  ...observation,
  origin: observation.origin === 'ai' ? ('AI' as const) : ('FETCH' as const),
});

const alertData = (alert: NewAlert) => ({
  id: alert.id,
  householdId: alert.householdId,
  itemId: alert.itemId,
  reason: alert.reason,
  price: alert.price,
  currency: alert.currency,
  createdAt: alert.createdAt,
});

type AlertRow = Omit<AlertRecord, 'price'> & { price: Prisma.Decimal };

const toAlert = (row: AlertRow): AlertRecord => ({
  id: row.id,
  householdId: row.householdId,
  itemId: row.itemId,
  reason: row.reason,
  price: row.price.toString(),
  currency: row.currency,
  createdAt: row.createdAt,
  readAt: row.readAt,
});

/** Prisma adapter for the price tracker. Every read and write carries the household filter. */
function itemUpdateData(patch: TrackedItemPatch): Prisma.PriceTrackingItemUncheckedUpdateManyInput {
  const data: Prisma.PriceTrackingItemUncheckedUpdateManyInput = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.imageUrl !== undefined) data.imageUrl = patch.imageUrl;
  if (patch.currency !== undefined) data.currency = patch.currency;
  if (patch.lastPrice !== undefined) data.lastPrice = patch.lastPrice;
  if (patch.availability !== undefined) data.availability = patch.availability;
  if (patch.targetPrice !== undefined) data.targetPrice = patch.targetPrice;
  if (patch.targetCurrency !== undefined) data.targetCurrency = patch.targetCurrency;
  if (patch.lastCheckedAt !== undefined) data.lastCheckedAt = patch.lastCheckedAt;
  if (patch.lastFailureReason !== undefined) data.lastFailureReason = patch.lastFailureReason;
  if (patch.status !== undefined) data.status = patch.status;
  return data;
}

export class PrismaPriceTrackingRepository implements PriceTrackingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listItems(householdId: string): Promise<TrackedItem[]> {
    const rows = await this.prisma.priceTrackingItem.findMany({ where: { householdId }, orderBy: { createdAt: 'asc' } });
    return rows.map(toItem);
  }

  async listCheckCandidates(householdId: string): Promise<CheckCandidate[]> {
    const rows = await this.prisma.priceTrackingItem.findMany({
      where: { householdId },
      select: { id: true, lastCheckedAt: true, status: true },
    });
    return rows.map((r) => ({ id: r.id, lastCheckedAt: r.lastCheckedAt, status: r.status }));
  }

  async findItem(householdId: string, itemId: string): Promise<TrackedItem | null> {
    const row = await this.prisma.priceTrackingItem.findFirst({ where: { id: itemId, householdId } });
    return row ? toItem(row) : null;
  }

  async findItemBySourceUrl(householdId: string, sourceUrl: string): Promise<TrackedItem | null> {
    const row = await this.prisma.priceTrackingItem.findFirst({ where: { householdId, sourceUrl } });
    return row ? toItem(row) : null;
  }

  async insertItem(item: TrackedItem, firstObservation?: NewObservation): Promise<void> {
    const created = this.prisma.priceTrackingItem.create({
      data: {
        id: item.id,
        householdId: item.householdId,
        sourceUrl: item.sourceUrl,
        storeKey: item.storeKey,
        name: item.name,
        imageUrl: item.imageUrl,
        currency: item.currency,
        lastPrice: item.lastPrice,
        availability: item.availability,
        targetPrice: item.targetPrice,
        targetCurrency: item.targetCurrency,
        lastCheckedAt: item.lastCheckedAt,
        lastFailureReason: item.lastFailureReason,
        status: item.status,
        createdAt: item.createdAt,
      },
    });
    if (!firstObservation) {
      await created;
      return;
    }
    await this.prisma.$transaction([created, this.prisma.priceTrackingObservation.create({ data: observationData(firstObservation) })]);
  }

  async updateItem(householdId: string, itemId: string, patch: TrackedItemPatch): Promise<void> {
    const data = itemUpdateData(patch);
    // updateMany with the household in the filter: another household's row is never touched.
    const result = await this.prisma.priceTrackingItem.updateMany({ where: { id: itemId, householdId }, data });
    if (result.count !== 1) throw new Error('price-tracking item not found for this household');
  }

  /** The household filter is in the delete itself; the database cascades the history and the alerts. */
  async deleteItem(householdId: string, itemId: string): Promise<boolean> {
    const result = await this.prisma.priceTrackingItem.deleteMany({ where: { id: itemId, householdId } });
    return result.count === 1;
  }

  async insertObservation(observation: NewObservation): Promise<void> {
    await this.assertItemOwnedBy(observation.householdId, observation.itemId);
    await this.prisma.priceTrackingObservation.create({ data: observationData(observation) });
  }

  /** An observation must point at an item of the same household; the write itself carries no household filter. */
  private async assertItemOwnedBy(householdId: string, itemId: string): Promise<void> {
    const owned = await this.prisma.priceTrackingItem.findFirst({ where: { id: itemId, householdId }, select: { id: true } });
    if (!owned) throw new Error('price-tracking item not found for this household');
  }

  async insertFetchedObservation(observation: NewObservation, effects: ReportedEffects): Promise<void> {
    await this.assertItemOwnedBy(observation.householdId, observation.itemId);
    await this.prisma.$transaction([
      this.prisma.priceTrackingObservation.create({ data: observationData(observation) }),
      ...this.effectWrites(observation, effects),
    ]);
  }

  /** The alerts and the new state of the item. Household in the filter: another household's item is never touched. */
  private effectWrites(observation: NewObservation, effects: ReportedEffects) {
    return [
      ...effects.alerts.map((alert) => this.prisma.priceTrackingAlert.create({ data: alertData(alert) })),
      this.prisma.priceTrackingItem.updateMany({
        where: { id: observation.itemId, householdId: observation.householdId },
        data: itemUpdateData(effects.patch),
      }),
    ];
  }

  async insertReportedObservation(observation: NewObservation, context: ReportContext, effects: ReportedEffects): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.priceTrackingObservation.create({
        data: { ...observationData(observation), idempotencyKey: context.idempotencyKey },
      }),
      ...this.effectWrites(observation, effects),
      // Neither the price nor the product address goes into the audit trail (ADR-0056, point 9).
      this.prisma.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: observation.householdId,
          actorType: 'AI',
          actorId: context.actorId,
          action: 'price_tracking.observation_recorded',
          entityType: 'PriceTrackingObservation',
          entityId: observation.id,
        },
      }),
    ]);
  }

  async findObservationByKey(householdId: string, idempotencyKey: string): Promise<NewObservation | null> {
    const row = await this.prisma.priceTrackingObservation.findFirst({ where: { householdId, idempotencyKey } });
    return row ? toObservation(row) : null;
  }

  async listObservations(householdId: string, itemId: string, limit?: number): Promise<NewObservation[]> {
    const rows = await this.prisma.priceTrackingObservation.findMany({
      where: { householdId, itemId },
      orderBy: { checkedAt: 'desc' },
      take: limit,
    });
    return rows.reverse().map(toObservation);
  }

  async listAlerts(householdId: string, limit?: number): Promise<AlertRecord[]> {
    const rows = await this.prisma.priceTrackingAlert.findMany({
      where: { householdId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map(toAlert);
  }

  async findAlert(householdId: string, alertId: string): Promise<AlertRecord | null> {
    const row = await this.prisma.priceTrackingAlert.findFirst({ where: { id: alertId, householdId } });
    return row ? toAlert(row) : null;
  }

  async markAlertRead(householdId: string, alertId: string, readAt: Date): Promise<boolean> {
    const updated = await this.prisma.priceTrackingAlert.updateMany({
      where: { id: alertId, householdId, readAt: null },
      data: { readAt },
    });
    if (updated.count > 0) return true;
    const owned = await this.prisma.priceTrackingAlert.count({ where: { id: alertId, householdId } });
    return owned > 0;
  }

  async insertAlert(alert: NewAlert): Promise<void> {
    await this.prisma.priceTrackingAlert.create({ data: alertData(alert) });
  }

  async findStoreState(householdId: string, storeId: string): Promise<StoreState | null> {
    const row = await this.prisma.priceTrackingStoreState.findFirst({ where: { householdId, storeId } });
    if (!row) return null;
    return { status: STORE_STATUS_FROM[row.status], reason: row.reason ? IMPEDIMENT_FROM[row.reason] : null, since: row.since };
  }

  async saveStoreState(householdId: string, storeId: string, state: StoreState): Promise<void> {
    const data = {
      status: STORE_STATUS_TO[state.status],
      reason: state.reason ? IMPEDIMENT_TO[state.reason] : null,
      since: state.since,
    };
    await this.prisma.priceTrackingStoreState.upsert({
      where: { householdId_storeId: { householdId, storeId } },
      create: { householdId, storeId, ...data },
      update: data,
    });
  }
}

const STORE_STATUS_TO: Record<StoreStatus, 'ACTIVE' | 'LIMITED' | 'DISABLED'> = {
  ativo: 'ACTIVE',
  limitado: 'LIMITED',
  desativado: 'DISABLED',
};
const STORE_STATUS_FROM: Record<'ACTIVE' | 'LIMITED' | 'DISABLED', StoreStatus> = {
  ACTIVE: 'ativo',
  LIMITED: 'limitado',
  DISABLED: 'desativado',
};
const IMPEDIMENT_TO: Record<StoreImpediment, 'ACCESS_CHALLENGE' | 'ACCESS_DENIED'> = {
  'access-challenge': 'ACCESS_CHALLENGE',
  'access-denied': 'ACCESS_DENIED',
};
const IMPEDIMENT_FROM: Record<'ACCESS_CHALLENGE' | 'ACCESS_DENIED', StoreImpediment> = {
  ACCESS_CHALLENGE: 'access-challenge',
  ACCESS_DENIED: 'access-denied',
};
