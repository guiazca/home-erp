import { DeferJob } from '../../../platform/jobs/drain-queue';
import type { NewJob, Job } from '../../../platform/jobs/in-memory-job-queue';
import type { MailMessageMetadata } from '../domain/mail-classification';
import { collectMessageIds, MailProviderError, MAX_PAGE_SIZE, type MailProvider, type MailTrashProvider } from '../domain/mail-provider';
import { MailTrashError, trashInGroups } from '../domain/mail-trash';
import { MailAccountsError } from './mail-accounts.service';
import type { MailSyncErrorCode } from './mail-accounts.ports';

/**
 * Metadata sync for one connected mail account, run as a job on the platform queue (ADR-0011).
 * Delivery is at least once, so `runMailSync` is safe to run twice: it compares the mailbox with what
 * is stored, reads only the messages it does not have yet, forgets the ones that left and moves to the
 * trash the new ones of blocked senders. What was read
 * is stored as it goes, so a mailbox that takes several runs always moves forward.
 * Every read is scoped by household and account. No HTTP, no credentials and no bodies are handled
 * here (ADR-0055, points 2 and 6).
 */

export const MAIL_SYNC_JOB = 'mail.sync';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Messages read at the same time, and stored together. */
const READ_BATCH = 5;
/** Gmail counts its quota per user and per minute. */
const RATE_LIMIT_WAIT_MS = 60_000;
/** Pause between the runs of a long read, so the drain loop ends and other accounts get their turn. */
const NEXT_RUN_WAIT_MS = 10_000;

export interface SyncAccount {
  id: string;
  householdId: string;
  status: 'CONNECTED' | 'DISCONNECTED';
  provider: 'GMAIL' | 'OUTLOOK';
}

/** What a run leaves on the account. An absent field keeps its value. */
export interface MailSyncState {
  lastSyncAttemptAt?: Date;
  lastSyncedAt?: Date;
  lastSyncError?: MailSyncErrorCode | null;
  providerAccountRef?: string;
}

export interface MailSyncPorts {
  /** Returns the account only when it belongs to the household; otherwise null. */
  findAccount: (householdId: string, accountId: string) => Promise<SyncAccount | null>;
  /** Null when no provider adapter exists for the account. */
  providerFor: (account: SyncAccount) => (MailProvider & MailTrashProvider) | null;
  listStoredIds: (householdId: string, accountId: string) => Promise<string[]>;
  /** Adds messages to a connected account. A message already stored is left as it is. */
  addMetadata: (householdId: string, accountId: string, messages: MailMessageMetadata[]) => Promise<void>;
  removeMetadata: (householdId: string, accountId: string, providerMessageIds: string[]) => Promise<void>;
  /** Stored messages that a blocked sender wrote after being blocked. */
  listBlockedMessageIds: (householdId: string, accountId: string) => Promise<string[]>;
  /** Records how many messages a block moved, never whose. */
  recordBlockedTrash: (householdId: string, accountId: string, trashedCount: number) => Promise<void>;
  saveState: (householdId: string, accountId: string, state: MailSyncState) => Promise<void>;
  now: () => Date;
}

export interface MailSyncLimits {
  /** Newest messages kept per account. */
  maxMessages: number;
  /** Messages read in one run. The rest continues in the next run, so one mailbox never holds the queue. */
  maxReadsPerRun: number;
}

export type MailSyncOutcome =
  | { status: 'synced'; count: number }
  | { status: 'partial'; remaining: number }
  | { status: 'skipped'; reason: 'account-not-found' | 'account-disconnected' | 'no-provider' };

export interface MailSyncPayload {
  accountId: string;
}

/** Accepts exactly one field: any other key, including a token, is rejected. */
export const parseMailSyncPayload = (payload: unknown): MailSyncPayload => {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('mail sync payload must be an object');
  }
  const keys = Object.keys(payload);
  const accountId = (payload as { accountId?: unknown }).accountId;
  if (keys.length !== 1 || keys[0] !== 'accountId' || typeof accountId !== 'string' || !UUID.test(accountId)) {
    throw new Error('mail sync payload must be exactly { accountId: uuid }');
  }
  return { accountId };
};

export const runMailSync = async (
  ports: MailSyncPorts,
  input: { householdId: string; accountId: string } & MailSyncLimits,
): Promise<MailSyncOutcome> => {
  const { householdId, accountId } = input;
  const account = await ports.findAccount(householdId, accountId);
  if (account === null) return { status: 'skipped', reason: 'account-not-found' };
  if (account.status !== 'CONNECTED') return { status: 'skipped', reason: 'account-disconnected' };

  const provider = ports.providerFor(account);
  if (provider === null) return { status: 'skipped', reason: 'no-provider' };

  await ports.saveState(householdId, accountId, { lastSyncAttemptAt: ports.now() });
  await ports.saveState(householdId, accountId, { providerAccountRef: await provider.mailboxAddress() });

  const ids = await collectMessageIds(provider, { maxMessages: input.maxMessages, pageSize: MAX_PAGE_SIZE });
  const inMailbox = new Set(ids);
  const stored = new Set(await ports.listStoredIds(householdId, accountId));
  const gone = [...stored].filter((id) => !inMailbox.has(id));
  if (gone.length > 0) await ports.removeMetadata(householdId, accountId, gone);

  const missing = ids.filter((id) => !stored.has(id));
  const now = missing.slice(0, input.maxReadsPerRun);
  for (let i = 0; i < now.length; i += READ_BATCH) {
    // Settled, not all: what was read before a refusal is kept, and the next run continues from there.
    const read = await Promise.allSettled(now.slice(i, i + READ_BATCH).map((id) => provider.readMessageMetadata(id)));
    const messages = read.flatMap((r) => (r.status === 'fulfilled' && r.value !== null ? [r.value] : []));
    if (messages.length > 0) await ports.addMetadata(householdId, accountId, messages);
    const failed = read.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
  }
  await trashBlocked(ports, provider, householdId, accountId);

  if (missing.length > now.length) return { status: 'partial', remaining: missing.length - now.length };
  await ports.saveState(householdId, accountId, { lastSyncedAt: ports.now(), lastSyncError: null });
  return { status: 'synced', count: ids.length };
};

/**
 * Moves to the trash what blocked senders wrote. It starts from the stored messages, so one that failed
 * to move is tried again in the next run.
 */
const trashBlocked = async (ports: MailSyncPorts, provider: MailTrashProvider, householdId: string, accountId: string): Promise<void> => {
  const ids = await ports.listBlockedMessageIds(householdId, accountId);
  if (ids.length === 0) return;
  const settle = async (moved: readonly string[]): Promise<void> => {
    if (moved.length === 0) return;
    await ports.removeMetadata(householdId, accountId, [...moved]);
    await ports.recordBlockedTrash(householdId, accountId, moved.length);
  };
  try {
    await trashInGroups(provider, ids);
  } catch (error) {
    if (!(error instanceof MailTrashError)) throw error;
    await settle(error.movedIds);
    throw error.reason;
  }
  await settle(ids);
};

/** What the holder can do about a failure: connect again, check the Google settings, or just wait. */
export const mailSyncErrorCode = (error: unknown): MailSyncErrorCode => {
  if (error instanceof MailAccountsError) return error.code === 'MAIL_GMAIL_RECONNECT' ? 'RECONNECT' : 'TEMPORARY';
  if (error instanceof MailProviderError && error.failure === 'unauthorized') return 'RECONNECT';
  if (error instanceof MailProviderError && error.failure === 'refused') return 'REFUSED';
  return 'TEMPORARY';
};

/** Job handler for the drain loop. The household comes from the job row, never from the payload. */
export const mailSyncJobHandler =
  (ports: MailSyncPorts, limits: MailSyncLimits) =>
  async (job: Pick<Job, 'householdId' | 'payload'>): Promise<MailSyncOutcome | null> => {
    const { accountId } = parseMailSyncPayload(job.payload);
    const { householdId } = job;
    let outcome: MailSyncOutcome;
    try {
      outcome = await runMailSync(ports, { householdId, accountId, ...limits });
    } catch (error) {
      if (error instanceof MailProviderError && error.failure === 'rate-limited') {
        throw new DeferJob(new Date(ports.now().getTime() + RATE_LIMIT_WAIT_MS));
      }
      const lastSyncError = mailSyncErrorCode(error);
      await ports.saveState(householdId, accountId, { lastSyncError });
      // Trying again changes nothing until the holder acts, so only a temporary failure goes back to the queue.
      if (lastSyncError === 'TEMPORARY') throw error;
      return null;
    }
    if (outcome.status === 'partial') throw new DeferJob(new Date(ports.now().getTime() + NEXT_RUN_WAIT_MS));
    return outcome;
  };

export const enqueueMailSync = <Id extends string | Promise<string>>(
  queue: { enqueue(input: NewJob): Id },
  householdId: string,
  accountId: string,
  runAfter: Date,
): Id => queue.enqueue({ householdId, kind: MAIL_SYNC_JOB, payload: { accountId } satisfies MailSyncPayload, runAfter });
