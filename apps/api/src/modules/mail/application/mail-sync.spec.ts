import { describe, expect, it, vi } from 'vitest';
import type { MailMessageMetadata } from '../domain/mail-classification';
import { MailProviderError } from '../domain/mail-provider';
import { DeferJob } from '../../../platform/jobs/drain-queue';
import type { PostgresJobQueue } from '../../../platform/jobs/postgres-job-queue';
import {
  MAIL_SYNC_JOB,
  enqueueMailSync,
  mailSyncJobHandler,
  parseMailSyncPayload,
  runMailSync,
  type MailSyncPorts,
  type MailSyncState,
  type SyncAccount,
} from './mail-sync';
import { MailAccountsError } from './mail-accounts.service';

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

const NOW = new Date('2026-12-29T10:00:00Z');
const RUN = { householdId: HOUSE_A, accountId: ACCOUNT_A, maxMessages: 100, maxReadsPerRun: 50 };

/** A mailbox and a store that behave like the real ones, so a second run sees what the first one left. */
const setup = (mailbox: string[] = ['m1', 'm2'], overrides: Partial<MailSyncPorts> = {}) => {
  const stored = new Map<string, MailMessageMetadata>();
  const states: MailSyncState[] = [];
  const provider = {
    mailboxAddress: vi.fn(() => Promise.resolve('pessoa@example.test')),
    listMessageIds: vi.fn(() => Promise.resolve({ ids: mailbox, nextPageToken: null })),
    readMessageMetadata: vi.fn((id: string): Promise<MailMessageMetadata | null> => Promise.resolve(message(id))),
    trashMessage: vi.fn((_id: string) => Promise.resolve()),
  };
  const ports: MailSyncPorts = {
    findAccount: vi.fn().mockResolvedValue(connected),
    providerFor: vi.fn().mockReturnValue(provider),
    listStoredIds: () => Promise.resolve([...stored.keys()]),
    addMetadata: (_h, _a, messages) => Promise.resolve(messages.forEach((m) => stored.set(m.providerMessageId, m))),
    removeMetadata: (_h, _a, ids) => Promise.resolve(ids.forEach((id) => stored.delete(id))),
    listBlockedMessageIds: () => Promise.resolve([]),
    recordBlockedTrash: vi.fn(() => Promise.resolve()),
    saveState: (_h, _a, state) => Promise.resolve(void states.push(state)),
    now: () => NOW,
    ...overrides,
  };
  const state = (): MailSyncState => Object.assign({}, ...states) as MailSyncState;
  return { ports, provider, stored, mailbox, state };
};

describe('runMailSync (ADR-0055, points 2 and 5)', () => {
  it('stores the messages of a connected account, its address and when it was read', async () => {
    const { ports, stored, state } = setup();

    await expect(runMailSync(ports, RUN)).resolves.toEqual({ status: 'synced', count: 2 });

    expect(ports.findAccount).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A);
    expect([...stored.keys()]).toEqual(['m1', 'm2']);
    expect(state()).toEqual({ lastSyncAttemptAt: NOW, lastSyncedAt: NOW, lastSyncError: null, providerAccountRef: 'pessoa@example.test' });
  });

  it('reads only what is new on the next run, and forgets what left the mailbox', async () => {
    const { ports, provider, stored, mailbox } = setup();
    await runMailSync(ports, RUN);
    provider.readMessageMetadata.mockClear();
    mailbox.splice(0, 2, 'm3', 'm2');

    await runMailSync(ports, RUN);

    expect(provider.readMessageMetadata.mock.calls).toEqual([['m3']]);
    expect([...stored.keys()].sort()).toEqual(['m2', 'm3']);
  });

  it('reads a large mailbox in parts, and only the last one counts as complete', async () => {
    const { ports, stored, state } = setup(['m1', 'm2', 'm3']);
    const parts = { ...RUN, maxReadsPerRun: 2 };

    await expect(runMailSync(ports, parts)).resolves.toEqual({ status: 'partial', remaining: 1 });
    expect(stored.size).toBe(2);
    expect(state().lastSyncedAt).toBeUndefined();

    await expect(runMailSync(ports, parts)).resolves.toEqual({ status: 'synced', count: 3 });
    expect(stored.size).toBe(3);
  });

  it('keeps what was read before a failure, and goes on from there', async () => {
    const { ports, provider, stored } = setup();
    provider.readMessageMetadata.mockImplementationOnce((id) => Promise.resolve(message(id))).mockRejectedValueOnce(new Error('rede'));

    await expect(runMailSync(ports, RUN)).rejects.toThrow('rede');
    expect([...stored.keys()]).toEqual(['m1']);

    await runMailSync(ports, RUN);
    expect([...stored.keys()]).toEqual(['m1', 'm2']);
  });

  it('keeps at most maxMessages messages', async () => {
    const { ports, stored } = setup(['m1', 'm2', 'm3']);

    await runMailSync(ports, { ...RUN, maxMessages: 2 });

    expect([...stored.keys()]).toEqual(['m1', 'm2']);
  });

  it.each([
    ['belongs to another household', { findAccount: () => Promise.resolve(null) }, 'account-not-found'],
    ['is disconnected', { findAccount: () => Promise.resolve({ ...connected, status: 'DISCONNECTED' as const }) }, 'account-disconnected'],
    ['has no provider adapter', { providerFor: () => null }, 'no-provider'],
  ])('reads and writes nothing when the account %s', async (_label, overrides, reason) => {
    const { ports, provider, stored, state } = setup(['m1'], overrides);

    await expect(runMailSync(ports, { ...RUN, householdId: HOUSE_B })).resolves.toEqual({ status: 'skipped', reason });

    expect(provider.listMessageIds).not.toHaveBeenCalled();
    expect(stored.size).toBe(0);
    expect(state()).toEqual({});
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
  const LIMITS = { maxMessages: 100, maxReadsPerRun: 1 };
  const JOB = { householdId: HOUSE_A, payload: { accountId: ACCOUNT_A } };
  const failWith = (error: Error) => {
    const h = setup();
    h.provider.listMessageIds.mockRejectedValue(error);
    return { ...h, run: mailSyncJobHandler(h.ports, LIMITS)(JOB) };
  };

  it('runs for the household of the job row, and refuses a payload it cannot parse', async () => {
    const { ports } = setup(['m1']);

    await mailSyncJobHandler(ports, LIMITS)(JOB);
    expect(ports.findAccount).toHaveBeenCalledWith(HOUSE_A, ACCOUNT_A);

    await expect(mailSyncJobHandler(ports, LIMITS)({ householdId: HOUSE_A, payload: { accountId: 'x' } })).rejects.toThrow();
    expect(ports.findAccount).toHaveBeenCalledTimes(1);
  });

  it('puts the job back for later while there are messages to read, or when Gmail asks to slow down', async () => {
    await expect(mailSyncJobHandler(setup().ports, LIMITS)(JOB)).rejects.toBeInstanceOf(DeferJob);

    const limited = failWith(new MailProviderError('gmail request failed with status 429', 'rate-limited'));
    await expect(limited.run).rejects.toMatchObject({ runAfter: new Date(NOW.getTime() + 60_000) });
    expect(limited.state().lastSyncError).toBeUndefined();
  });

  it.each([
    ['RECONNECT', new MailProviderError('401', 'unauthorized')],
    ['RECONNECT', new MailAccountsError('MAIL_GMAIL_RECONNECT')],
    ['REFUSED', new MailProviderError('403', 'refused')],
  ])('records %s and does not try again by itself', async (code, error) => {
    const { run, state } = failWith(error);

    await expect(run).resolves.toBeNull();
    expect(state()).toMatchObject({ lastSyncError: code });
    expect(state().lastSyncedAt).toBeUndefined();
  });

  it('records a passing failure and lets the queue try again', async () => {
    const { run, state } = failWith(new MailProviderError('500'));

    await expect(run).rejects.toThrow('500');
    expect(state().lastSyncError).toBe('TEMPORARY');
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

describe('blocked senders (ADR-0055, emenda de 30/12/2026)', () => {
  const blocking = (blocked: string[]) => {
    const all = setup(['m1', 'm2', 'm3']);
    all.ports.listBlockedMessageIds = () => Promise.resolve(blocked.filter((id) => all.stored.has(id)));
    return all;
  };

  it('moves their messages to the trash, forgets them and records only how many', async () => {
    const { ports, provider, stored } = blocking(['m1', 'm3']);

    await runMailSync(ports, RUN);

    expect(provider.trashMessage.mock.calls.map(([id]) => id)).toEqual(['m1', 'm3']);
    expect([...stored.keys()]).toEqual(['m2']);
    expect(ports.recordBlockedTrash).toHaveBeenCalledExactlyOnceWith(HOUSE_A, ACCOUNT_A, 2);
  });

  it('trashes and records nothing when no blocked sender wrote', async () => {
    const { ports, provider } = blocking([]);
    await runMailSync(ports, RUN);
    expect(provider.trashMessage).not.toHaveBeenCalled();
    expect(ports.recordBlockedTrash).not.toHaveBeenCalled();
  });

  it('keeps what failed to move, says why, and tries it again in the next run', async () => {
    const { ports, provider, stored } = blocking(['m1', 'm3']);
    const slow = new MailProviderError('slow down', 'rate-limited');
    provider.trashMessage.mockImplementationOnce(() => Promise.resolve()).mockRejectedValueOnce(slow);

    await expect(runMailSync(ports, RUN)).rejects.toBe(slow);
    expect([...stored.keys()].sort()).toEqual(['m2', 'm3']);
    expect(ports.recordBlockedTrash).toHaveBeenLastCalledWith(HOUSE_A, ACCOUNT_A, 1);

    await runMailSync(ports, RUN);
    expect([...stored.keys()]).toEqual(['m2']);
  });
});
