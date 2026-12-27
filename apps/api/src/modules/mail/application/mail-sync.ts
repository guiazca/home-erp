import type { NewJob, Job } from '../../../platform/jobs/in-memory-job-queue';
import type { MailMessageMetadata } from '../domain/mail-classification';
import { collectMessageMetadata, type MailProvider } from '../domain/mail-provider';

/**
 * Metadata sync for one connected mail account, run as a job on the platform queue (ADR-0011).
 * Delivery is at least once, so `runMailSync` is safe to run twice: it replaces the stored metadata
 * of the account rather than appending to it. Every read is scoped by household and account.
 * No HTTP, no credentials and no bodies are handled here (ADR-0055, points 2 and 6).
 */

export const MAIL_SYNC_JOB = 'mail.sync';
const PAGE_SIZE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SyncAccount {
  id: string;
  householdId: string;
  status: 'CONNECTED' | 'DISCONNECTED';
  provider: 'GMAIL' | 'OUTLOOK';
}

export interface MailSyncPorts {
  /** Returns the account only when it belongs to the household; otherwise null. */
  findAccount: (householdId: string, accountId: string) => Promise<SyncAccount | null>;
  /**
   * Null when no provider adapter exists for the account yet. May be async: the Gmail adapter needs
   * a valid access token, which is obtained (and refreshed when expired) only when the job runs.
   */
  providerFor: (account: SyncAccount) => MailProvider | null | Promise<MailProvider | null>;
  /** Replaces the stored metadata of the account in one write. */
  storeMetadata: (householdId: string, accountId: string, messages: MailMessageMetadata[]) => Promise<void>;
}

export type MailSyncOutcome =
  { status: 'synced'; count: number } | { status: 'skipped'; reason: 'account-not-found' | 'account-disconnected' | 'no-provider' };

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
  input: { householdId: string; accountId: string; maxMessages: number },
): Promise<MailSyncOutcome> => {
  const account = await ports.findAccount(input.householdId, input.accountId);
  if (account === null) {
    return { status: 'skipped', reason: 'account-not-found' };
  }
  if (account.status !== 'CONNECTED') {
    return { status: 'skipped', reason: 'account-disconnected' };
  }

  const provider = await ports.providerFor(account);
  if (provider === null) {
    return { status: 'skipped', reason: 'no-provider' };
  }

  const messages = await collectMessageMetadata(provider, { maxMessages: input.maxMessages, pageSize: PAGE_SIZE });
  await ports.storeMetadata(input.householdId, input.accountId, messages);
  return { status: 'synced', count: messages.length };
};

/** Job handler for the drain loop. The household comes from the job row, never from the payload. */
export const mailSyncJobHandler =
  (ports: MailSyncPorts, options: { maxMessages: number }) =>
  async (job: Pick<Job, 'householdId' | 'payload'>): Promise<MailSyncOutcome> => {
    const { accountId } = parseMailSyncPayload(job.payload);
    return runMailSync(ports, { householdId: job.householdId, accountId, maxMessages: options.maxMessages });
  };

export const enqueueMailSync = <Id extends string | Promise<string>>(
  queue: { enqueue(input: NewJob): Id },
  householdId: string,
  accountId: string,
  runAfter: Date,
): Id => queue.enqueue({ householdId, kind: MAIL_SYNC_JOB, payload: { accountId } satisfies MailSyncPayload, runAfter });
