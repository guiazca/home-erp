/**
 * Storage port (ADR-0010). The domain never touches file paths directly;
 * blobs live behind this interface so the adapter can be replaced.
 */
export const STORAGE_PORT = Symbol('STORAGE_PORT');

export interface StoredBlobInfo {
  key: string;
  modifiedAt: Date;
}

export interface StoragePort {
  /** Stores a blob under a household-scoped key. Never overwrites. */
  put(householdId: string, key: string, data: Buffer): Promise<void>;
  get(householdId: string, key: string): Promise<Buffer>;
  delete(householdId: string, key: string): Promise<void>;
  exists(householdId: string, key: string): Promise<boolean>;
  /** Every blob of a household, with its modification time (for the collector). */
  list(householdId: string): Promise<StoredBlobInfo[]>;
  /** Removes files left half written by an interrupted `put`, older than `before`. */
  removeAbandonedWrites?(householdId: string, before: Date): Promise<number>;
  /** SHA-256 hex digest of the stored blob. */
  checksum(householdId: string, key: string): Promise<string>;
}
