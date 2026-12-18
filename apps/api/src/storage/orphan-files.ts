/**
 * Orphan file selection for the storage collector (#132, option A).
 *
 * A blob is an orphan when no file object refers to its key and it is older
 * than the grace period: an import writes the blob before its database row
 * commits, so a young blob may still be on its way to being referenced.
 * Only server-generated keys (UUIDs, invariant I10) are ever considered.
 */
export interface StoredBlob {
  householdId: string;
  key: string;
  modifiedAt: Date;
}

const SERVER_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function selectOrphans(
  blobs: readonly StoredBlob[],
  referencedKeys: ReadonlySet<string>,
  now: Date,
  graceMs: number,
): StoredBlob[] {
  return blobs.filter(
    (blob) =>
      SERVER_KEY.test(blob.key) &&
      !referencedKeys.has(blob.key) &&
      now.getTime() - blob.modifiedAt.getTime() >= graceMs,
  );
}
