/**
 * Mail account access rules (ADR-0053, points 1 and 5). Pure functions: no I/O,
 * no Prisma types. Fails closed: anything not explicitly allowed is denied.
 */

export interface MailAccountAccess {
  householdId: string;
  /** Person who owns the mailbox (the titular). Only the titular connects it. */
  holderPersonId: string;
  /** Set by the titular at connection time. Lets the household OWNER read (never manage). */
  ownerVisible: boolean;
  disconnected: boolean;
}

export interface MailActor {
  householdId: string;
  role: string;
  personId: string | null;
}

const isHolder = (actor: MailActor, account: MailAccountAccess): boolean =>
  actor.personId !== null && actor.personId === account.holderPersonId;

const sameHousehold = (actor: MailActor, account: MailAccountAccess): boolean =>
  actor.householdId === account.householdId;

/** Read the mailbox metadata: the titular always, OWNER only with owner_visible. */
export const canReadMailAccount = (actor: MailActor, account: MailAccountAccess): boolean => {
  if (!sameHousehold(actor, account) || account.disconnected) return false;
  if (isHolder(actor, account)) return true;
  return actor.role === 'OWNER' && account.ownerVisible;
};

/** Connect, renew or disconnect: only the titular. OWNER never manages someone else's account. */
export const canManageMailAccount = (actor: MailActor, account: MailAccountAccess): boolean =>
  sameHousehold(actor, account) && !account.disconnected && isHolder(actor, account);
