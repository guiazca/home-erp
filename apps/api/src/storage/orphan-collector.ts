import { Logger } from "@nestjs/common";
import { selectOrphans, type StoredBlob } from "./orphan-files";
import type { StoragePort } from "./storage.port";

export interface CollectionReport {
  scanned: number;
  deleted: number;
  failed: number;
}

/** Minimal shape of the database this collector reads: one household scope at a time. */
interface CollectorPrisma {
  household: { findMany(args: { select: { id: true } }): Promise<Array<{ id: string }>> };
  fileObject: {
    findMany(args: {
      where: { householdId: string };
      select: { storageKey: true };
    }): Promise<Array<{ storageKey: string }>>;
  };
}

/**
 * Removes blobs that no file object refers to (#132, option A). Each household
 * is checked against its own references only, and a blob younger than the
 * grace period is kept: an import may still be committing it. Every removal
 * is logged with its household and key, never with the content.
 */
export class OrphanCollector {
  private readonly logger = new Logger("OrphanCollector");

  constructor(
    private readonly prisma: CollectorPrisma,
    private readonly storage: StoragePort,
    private readonly clock: () => Date,
    private readonly graceMs: number,
  ) {}

  async run(): Promise<CollectionReport> {
    const report: CollectionReport = { scanned: 0, deleted: 0, failed: 0 };
    const households = await this.prisma.household.findMany({ select: { id: true } });
    for (const { id: householdId } of households) {
      const blobs: StoredBlob[] = (await this.storage.list(householdId)).map((b) => ({
        householdId,
        key: b.key,
        modifiedAt: b.modifiedAt,
      }));
      report.scanned += blobs.length;
      const rows = await this.prisma.fileObject.findMany({
        where: { householdId },
        select: { storageKey: true },
      });
      const referenced = new Set(rows.map((r) => r.storageKey));
      for (const orphan of selectOrphans(blobs, referenced, this.clock(), this.graceMs)) {
        try {
          await this.storage.delete(householdId, orphan.key);
          report.deleted += 1;
          this.logger.log(`orphan blob removed household=${householdId} key=${orphan.key}`);
        } catch (error) {
          report.failed += 1;
          this.logger.warn(
            `orphan blob not removed household=${householdId} key=${orphan.key}: ${(error as Error).message}`,
          );
        }
      }
    }
    return report;
  }
}
