/** Persistence port of the mail accounts. Every call is scoped by householdId (ADR-0055, point 5). */

export type MailProviderName = 'GMAIL' | 'OUTLOOK';
export type MailAccountStatusName = 'CONNECTED' | 'DISCONNECTED';

export interface MailAccountRecord {
  id: string;
  householdId: string;
  holderPersonId: string;
  provider: MailProviderName;
  label: string;
  providerAccountRef: string | null;
  status: MailAccountStatusName;
  ownerVisible: boolean;
  connectedAt: Date;
  disconnectedAt: Date | null;
}

export interface MailAccountsRepository {
  listByHousehold(householdId: string): Promise<MailAccountRecord[]>;
  findById(householdId: string, id: string): Promise<MailAccountRecord | null>;
  insert(record: MailAccountRecord): Promise<void>;
  update(
    householdId: string,
    id: string,
    patch: Partial<Pick<MailAccountRecord, 'ownerVisible' | 'status' | 'disconnectedAt'>>,
  ): Promise<void>;
}
