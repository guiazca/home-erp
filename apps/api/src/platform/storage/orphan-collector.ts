import { Logger } from '@nestjs/common';
import { selectOrphans, type StoredBlob } from './orphan-files';
import type { StoragePort } from './storage.port';
import { auditStamp } from '../audit/audit-event';

export interface CollectionReport {
  scanned: number;
  deleted: number;
  failed: number;
}

/** Minimal shape of the database this collector reads: one household scope at a time. */
interface CollectorPrisma {
  household: { findMany(args: { select: { id: true } }): Promise<Array<{ id: string }>> };
  fileObject: {
    findMany(args: { where: { householdId: string }; select: { storageKey: true } }): Promise<Array<{ storageKey: string }>>;
  };
  auditEvent: {
    create(args: { data: OrphanAuditRow }): Promise<unknown>;
  };
}

/** Audit row written before an orphan is removed (#284). Holds no content and no file name. */
interface OrphanAuditRow {
  id: string;
  householdId: string;
  actorType: 'SYSTEM';
  action: 'storage.orphan_removed';
  entityType: 'StoredBlob';
  entityId: string;
  reason: string;
}

/** What the collector needs from the maintenance flag (MaintenanceService). */
export interface CollectorMaintenance {
  current(): unknown;
  beginWork(): () => void;
}

const NO_MAINTENANCE: CollectorMaintenance = { current: () => null, beginWork: () => () => {} };

/**
 * Removes blobs that no file object refers to (#132, option A). Each household
 * is checked against its own references only, and a blob younger than the
 * grace period is kept: an import may still be committing it.
 *
 * Every removal is audited (#284). The audit row is written before the delete,
 * so no blob is ever removed without a record. If the delete then fails, the row
 * stays and the next run audits the same blob again; that repetition is the price
 * of never losing the record. Each removal is also logged with its household and
 * key, never with the content.
 *
 * A restore swaps the files and the database one after the other, and restored
 * blobs keep their old modification time: comparing them in between would
 * delete valid originals. So nothing runs while maintenance is on, and each
 * household counts as work in flight, which a restore waits for (BKP-008).
 */
export class OrphanCollector {
  private readonly logger = new Logger('OrphanCollector');

  constructor(
    private readonly prisma: CollectorPrisma,
    private readonly storage: StoragePort,
    private readonly clock: () => Date,
    private readonly graceMs: number,
    private readonly maintenance: CollectorMaintenance = NO_MAINTENANCE,
  ) {}

  async run(): Promise<CollectionReport> {
    const report: CollectionReport = { scanned: 0, deleted: 0, failed: 0 };
    const households = await this.prisma.household.findMany({ select: { id: true } });
    for (const { id: householdId } of households) {
      // No await between this check and beginWork.
      if (this.maintenance.current()) break;
      const done = this.maintenance.beginWork();
      try {
        await this.collectHousehold(householdId, report);
      } finally {
        done();
      }
    }
    return report;
  }

  private async collectHousehold(householdId: string, report: CollectionReport): Promise<void> {
    const blobs: StoredBlob[] = (await this.storage.list(householdId)).map((b) => ({
      householdId,
      key: b.key,
      modifiedAt: b.modifiedAt,
    }));
    report.scanned += blobs.length;
    // Never a blob, so nothing refers to it: only its age protects a write still going on.
    await this.storage.removeAbandonedWrites?.(householdId, new Date(this.clock().getTime() - this.graceMs));
    const rows = await this.prisma.fileObject.findMany({
      where: { householdId },
      select: { storageKey: true },
    });
    const referenced = new Set(rows.map((r) => r.storageKey));
    for (const orphan of selectOrphans(blobs, referenced, this.clock(), this.graceMs)) {
      try {
        await this.prisma.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: 'SYSTEM',
            action: 'storage.orphan_removed',
            entityType: 'StoredBlob',
            entityId: orphan.key,
            reason: 'blob without a file object',
          },
        });
        await this.storage.delete(householdId, orphan.key);
        report.deleted += 1;
        this.logger.log(`orphan blob removed household=${householdId} key=${orphan.key}`);
      } catch (error) {
        report.failed += 1;
        this.logger.warn(`orphan blob not removed household=${householdId} key=${orphan.key}: ${(error as Error).message}`);
      }
    }
  }
}
