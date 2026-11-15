import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StoragePort } from "./storage.port";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filesystem adapter. Physical names are server-generated UUIDs, never derived
 * from user input (invariant I10); both segments are validated so a crafted
 * value can never escape the root directory.
 */
export class FilesystemStorage implements StoragePort {
  constructor(private readonly root: string) {}

  private path(householdId: string, key: string): string {
    if (!UUID.test(householdId) || !UUID.test(key)) {
      throw new Error("Invalid storage key.");
    }
    return join(this.root, householdId, key);
  }

  async put(householdId: string, key: string, data: Buffer): Promise<void> {
    const target = this.path(householdId, key);
    await mkdir(join(this.root, householdId), { recursive: true });
    // 'wx' fails if the file exists: stored originals are immutable.
    await writeFile(target, data, { flag: "wx", mode: 0o600 });
  }

  async get(householdId: string, key: string): Promise<Buffer> {
    return readFile(this.path(householdId, key));
  }

  async delete(householdId: string, key: string): Promise<void> {
    await rm(this.path(householdId, key), { force: true });
  }

  async exists(householdId: string, key: string): Promise<boolean> {
    try {
      await stat(this.path(householdId, key));
      return true;
    } catch {
      return false;
    }
  }

  async checksum(householdId: string, key: string): Promise<string> {
    return createHash("sha256")
      .update(await this.get(householdId, key))
      .digest("hex");
  }
}
