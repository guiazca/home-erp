/**
 * Mail account access rules (ADR-0055, points 1 and 5). Pure functions: no I/O,
 * no Prisma types. Fails closed: anything not explicitly allowed is denied.
 */

export interface MailAccountAccess {
  householdId: string;
  /** Person who owns the mailbox (the titular). Only the titular connects it. */
  holderPersonId: string;
  /** Set by the titular at connection time. Lets the household OWNER read and manage (owner decision, 24/12/2026). */
  ownerVisible: boolean;
  /** False once the holder has been archived (left the household). Lets the OWNER take care of the account. */
  holderActive: boolean;
  disconnected: boolean;
}

export interface MailActor {
  householdId: string;
  role: string;
  personId: string | null;
  /** Login identity of the actor, used only for the audit trail. */
  userId?: string | null;
}

/** Household role name as stored by the household module; compared in one place (L03-24). */
const OWNER_ROLE = 'OWNER';

const isHolder = (actor: MailActor, account: MailAccountAccess): boolean =>
  actor.personId !== null && actor.personId === account.holderPersonId;

const sameHousehold = (actor: MailActor, account: MailAccountAccess): boolean => actor.householdId === account.householdId;

/** The one rule shared by read and manage: the titular always, OWNER only with owner_visible (L03-24). */
const canActOnAccount = (actor: MailActor, account: MailAccountAccess): boolean => {
  if (!sameHousehold(actor, account) || account.disconnected) return false;
  if (isHolder(actor, account)) return true;
  // An archived holder cannot act any more, so the OWNER takes care of the account (owner decision, 28/12/2026).
  return actor.role === OWNER_ROLE && (account.ownerVisible || !account.holderActive);
};

/** Read the mailbox metadata: the titular always, OWNER only with owner_visible. */
export const canReadMailAccount = (actor: MailActor, account: MailAccountAccess): boolean => canActOnAccount(actor, account);

/**
 * Connect, renew, disconnect and clean up. The titular always can. OWNER can only when the
 * titular set owner_visible (owner decision, 24/12/2026). Members and viewers never can.
 * Every cleanup action still needs a click from the user. The one automatic move is of new messages
 * from a sender the user blocked (owner decision, 30/12/2026).
 */
export const canManageMailAccount = (actor: MailActor, account: MailAccountAccess): boolean => canActOnAccount(actor, account);
