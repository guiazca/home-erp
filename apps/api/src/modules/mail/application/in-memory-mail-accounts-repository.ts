import type { MailAccountRecord, MailAccountsRepository } from './mail-accounts.ports';

/** Test double. Same household scoping rules as the Prisma repository. */
export class InMemoryMailAccountsRepository implements MailAccountsRepository {
  private readonly rows = new Map<string, MailAccountRecord>();

  listByHousehold(householdId: string): Promise<MailAccountRecord[]> {
    return Promise.resolve([...this.rows.values()].filter((r) => r.householdId === householdId));
  }

  findById(householdId: string, id: string): Promise<MailAccountRecord | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row && row.householdId === householdId ? { ...row } : null);
  }

  insert(record: MailAccountRecord): Promise<void> {
    this.rows.set(record.id, { ...record });
    return Promise.resolve();
  }

  update(
    householdId: string,
    id: string,
    patch: Partial<Pick<MailAccountRecord, 'ownerVisible' | 'status' | 'disconnectedAt'>>,
  ): Promise<void> {
    const row = this.rows.get(id);
    if (row && row.householdId === householdId) this.rows.set(id, { ...row, ...patch });
    return Promise.resolve();
  }

  /** Test helper: direct read, bypassing the service. */
  get(householdId: string, id: string): MailAccountRecord | undefined {
    const row = this.rows.get(id);
    return row && row.householdId === householdId ? row : undefined;
  }
}
