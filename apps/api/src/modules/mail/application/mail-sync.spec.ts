import { describe, expect, it, vi } from 'vitest';
import type { MailMessageMetadata } from '../domain/mail-classification';
import type { MailProvider } from '../domain/mail-provider';
import type { PostgresJobQueue } from '../../../platform/jobs/postgres-job-queue';
import {
  MAIL_SYNC_JOB,
  enqueueMailSync,
  mailSyncJobHandler,
  parseMailSyncPayload,
  runMailSync,
  type MailSyncPorts,
  type SyncAccount,
} from './mail-sync';

/** Synthetic identifiers and metadata only (ADR-0055, point 6). No real mailbox is used. */
const HOUSE_A = '11111111-1111-4111-8111-111111111111';
const HOUSE_B = '22222222-2222-4222-8222-222222222222';
const ACCOUNT_A = '33333333-3333-4333-8333-333333333333';

const message = (id: string): MailMessageMetadata => ({
  providerMessageId: id,
  sender: 'sender@example.test',
  subject: 'Assunto sintético',
  receivedAt: new Date('2026-11-20T00:00:00Z'),
  sizeBytes: 1024,
  hasAttachments: false,
  attachmentBytes: 0,
  listUnsubscribe: null,
});

const connected: SyncAccount = { id: ACCOUNT_A, householdId: HOUSE_A, status: 'CONNECTED', provider: 'GMAIL' };

const setup = (overrides: Partial<MailSyncPorts> = {}, messageIds = ['m1', 'm2']) => {
  const list = vi.fn().mockResolvedValue({ messages: messageIds.map(message), nextPageToken: null });
  const provider: MailProvider = { listMessageMetadata: list };
  const ports: MailSyncPorts = {
    findAccount: vi.fn().mockResolvedValue(connected),
    providerFor: vi.fn().mockReturnValue(provider),
    storeMetadata: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return { ports, provider, list };
};

describe('runMailSync (ADR-0055, points 2 and 5)', () => {
  it('waits for a provider that needs an access token before reading the mailbox', async () => {
    const base = setup();
    const { ports } = setup({ providerFor: vi.fn().mockResolvedValue(base.provider) });

    const outcome = await runMailSync(ports, { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 100 });

    expect(outcome).toEqual({ status: 'synced', count: 2 });
    expect(base.list).toHaveBeenCalled();
  });

  it('reads the metadata of a connected account of the same household and stores it', async () => {
    const { ports, list } = setup();

    const outcome = await runMailSync(ports, { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 100 });

    expect(outcome).toEqual({ status: 'synced', count: 2 });
    expect(ports.findAccount).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A);
    expect(list).toHaveBeenCalled();
    expect(ports.storeMetadata).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A, [message('m1'), message('m2')]);
  });

  it('never reads an account that belongs to another household, even if the job names it', async () => {
    const { ports, list } = setup({ findAccount: vi.fn().mockResolvedValue(null) });

    const outcome = await runMailSync(ports, { householdId: HOUSE_B, accountId: ACCOUNT_A, maxMessages: 100 });

    expect(outcome).toEqual({ status: 'skipped', reason: 'account-not-found' });
    expect(ports.findAccount).toHaveBeenCalledWith(HOUSE_B, ACCOUNT_A);
    expect(list).not.toHaveBeenCalled();
    expect(ports.storeMetadata).not.toHaveBeenCalled();
  });

  it('skips a disconnected account without contacting the provider', async () => {
    const { ports, list } = setup({
      findAccount: vi.fn().mockResolvedValue({ ...connected, status: 'DISCONNECTED' }),
    });

    const outcome = await runMailSync(ports, { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 100 });

    expect(outcome).toEqual({ status: 'skipped', reason: 'account-disconnected' });
    expect(list).not.toHaveBeenCalled();
    expect(ports.storeMetadata).not.toHaveBeenCalled();
  });

  it('skips when no provider adapter exists for the account yet', async () => {
    const { ports } = setup({ providerFor: vi.fn().mockReturnValue(null) });

    const outcome = await runMailSync(ports, { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 100 });

    expect(outcome).toEqual({ status: 'skipped', reason: 'no-provider' });
    expect(ports.storeMetadata).not.toHaveBeenCalled();
  });

  it('stores at most maxMessages messages', async () => {
    const { ports } = setup({}, ['m1', 'm2', 'm3']);

    const outcome = await runMailSync(ports, { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 2 });

    expect(outcome).toEqual({ status: 'synced', count: 2 });
    expect(ports.storeMetadata).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A, [message('m1'), message('m2')]);
  });

  it('propagates a storage failure so the job queue can retry it', async () => {
    const { ports } = setup({ storeMetadata: vi.fn().mockRejectedValue(new Error('storage down')) });

    await expect(runMailSync(ports, { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 10 })).rejects.toThrow('storage down');
  });
});

describe('parseMailSyncPayload', () => {
  it('accepts only an account identifier', () => {
    expect(parseMailSyncPayload({ accountId: ACCOUNT_A })).toEqual({ accountId: ACCOUNT_A });
  });

  it.each([null, {}, { accountId: 'not-a-uuid' }, { accountId: ACCOUNT_A, token: 'must-not-travel' }])(
    'rejects an invalid payload %o',
    (payload) => {
      expect(() => parseMailSyncPayload(payload)).toThrow();
    },
  );
});

describe('mailSyncJobHandler', () => {
  it('runs the sync for the household named on the job row', async () => {
    const { ports } = setup();
    const handler = mailSyncJobHandler(ports, { maxMessages: 50 });

    await handler({ householdId: HOUSE_A, payload: { accountId: ACCOUNT_A } });

    expect(ports.findAccount).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A);
  });

  it('rejects a payload it cannot parse, so the queue records a failure', async () => {
    const { ports } = setup();
    const handler = mailSyncJobHandler(ports, { maxMessages: 50 });

    await expect(handler({ householdId: HOUSE_A, payload: { accountId: 'x' } })).rejects.toThrow();
    expect(ports.findAccount).not.toHaveBeenCalled();
  });
});

describe('enqueueMailSync', () => {
  it('enqueues the sync job with only the account identifier as payload', () => {
    const queue = { enqueue: vi.fn().mockReturnValue('job-1') };
    const runAfter = new Date('2026-12-27T10:00:00Z');

    const id = enqueueMailSync(queue, HOUSE_A, ACCOUNT_A, runAfter);

    expect(id).toBe('job-1');
    expect(queue.enqueue).toHaveBeenCalledWith({
      householdId: HOUSE_A,
      kind: MAIL_SYNC_JOB,
      payload: { accountId: ACCOUNT_A },
      runAfter,
    });
  });

  // The real queue (PostgresJobQueue) answers with a promise.
  it('accepts the PostgreSQL queue and hands back its job id', async () => {
    const queue: Pick<PostgresJobQueue, 'enqueue'> = { enqueue: vi.fn().mockResolvedValue('job-2') };

    await expect(enqueueMailSync(queue, HOUSE_A, ACCOUNT_A, new Date('2026-12-27T10:00:00Z'))).resolves.toBe('job-2');
  });
});
