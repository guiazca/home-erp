import { describe, expect, it } from 'vitest';
import { MAX_TRASH_BATCH, planTrashBatch, type MailCleanupCandidate, type MailCleanupSelection } from './mail-cleanup';

/** Synthetic metadata only (ADR-0055, point 6). No real sender, subject or mailbox is used. */
const NOW = new Date('2026-12-01T00:00:00Z');
const MB = 1024 * 1024;

const candidate = (overrides: Partial<MailCleanupCandidate> = {}): MailCleanupCandidate => ({
  accountId: 'account-synthetic-1',
  providerMessageId: 'msg-synthetic-1',
  sender: 'sender-a@example.test',
  receivedAt: new Date('2026-11-20T00:00:00Z'),
  sizeBytes: 1 * MB,
  hasLargeAttachment: false,
  ...overrides,
});

const CANDIDATES: MailCleanupCandidate[] = [
  candidate({ providerMessageId: 'm1', sender: 'sender-a@example.test', sizeBytes: 2 * MB }),
  candidate({ providerMessageId: 'm2', sender: 'sender-a@example.test', sizeBytes: 3 * MB, accountId: 'account-synthetic-2' }),
  candidate({
    providerMessageId: 'm3',
    sender: 'sender-b@example.test',
    sizeBytes: 5 * MB,
    receivedAt: new Date('2024-01-01T00:00:00Z'),
    hasLargeAttachment: true,
  }),
];

describe('planTrashBatch (ADR-0055, cleanup rules: manual, trash only, preview before confirm)', () => {
  it('selects nothing when the selection has no criteria, so an empty request never touches the mailbox', () => {
    const plan = planTrashBatch(CANDIDATES, {}, NOW);
    expect(plan.messageCount).toBe(0);
    expect(plan.providerMessageIds).toEqual([]);
  });

  it('matches a sender typed with other capitals or surrounding spaces, as stored addresses are lower-case', () => {
    const plan = planTrashBatch(CANDIDATES, { senders: ['  Sender-B@Example.TEST '] }, NOW);
    expect(plan.providerMessageIds).toEqual(['m3']);
  });

  it('previews the messages of the selected senders with their count, size and affected accounts', () => {
    const selection: MailCleanupSelection = { senders: ['sender-a@example.test'] };
    const plan = planTrashBatch(CANDIDATES, selection, NOW);

    expect(plan.providerMessageIds.sort()).toEqual(['m1', 'm2']);
    expect(plan.messageCount).toBe(2);
    expect(plan.totalBytes).toBe(5 * MB);
    expect(plan.accountIds.sort()).toEqual(['account-synthetic-1', 'account-synthetic-2']);
  });

  it('selects only messages older than the given number of days', () => {
    const plan = planTrashBatch(CANDIDATES, { olderThanDays: 365 }, NOW);
    expect(plan.providerMessageIds).toEqual(['m3']);
  });

  it('keeps a message that is exactly as old as the limit: only older ones go', () => {
    const atLimit = candidate({ providerMessageId: 'exact', receivedAt: new Date('2026-11-01T00:00:00Z') });
    const older = candidate({ providerMessageId: 'older', receivedAt: new Date('2026-10-31T23:59:59Z') });
    expect(planTrashBatch([atLimit, older], { olderThanDays: 30 }, NOW).providerMessageIds).toEqual(['older']);
  });

  it('selects messages with a large attachment when asked', () => {
    const plan = planTrashBatch(CANDIDATES, { onlyLargeAttachments: true }, NOW);
    expect(plan.providerMessageIds).toEqual(['m3']);
  });

  it('combines criteria with AND, so a sender and an age limit both have to match', () => {
    const plan = planTrashBatch(CANDIDATES, { senders: ['sender-a@example.test'], olderThanDays: 365 }, NOW);
    expect(plan.providerMessageIds).toEqual([]);
  });

  it('always marks the plan as trash-only and requiring confirmation', () => {
    const plan = planTrashBatch(CANDIDATES, { senders: ['sender-b@example.test'] }, NOW);
    expect(plan.action).toBe('move-to-trash');
    expect(plan.requiresConfirmation).toBe(true);
  });

  it('does not mutate the candidate list', () => {
    const copy = JSON.parse(JSON.stringify(CANDIDATES));
    planTrashBatch(CANDIDATES, { senders: ['sender-a@example.test'] }, NOW);
    expect(JSON.parse(JSON.stringify(CANDIDATES))).toEqual(copy);
  });
});

describe('planTrashBatch with explicit message ids (ADR-0055, one message at a time)', () => {
  it('selects only the chosen messages, so one message can be trashed without its sender group', () => {
    const plan = planTrashBatch(CANDIDATES, { messageIds: ['m1'] }, NOW);
    expect(plan.providerMessageIds).toEqual(['m1']);
    expect(plan.messageCount).toBe(1);
  });

  it('combines ids with the sender criterion as an intersection', () => {
    const plan = planTrashBatch(CANDIDATES, { senders: ['sender-b@example.test'], messageIds: ['m1'] }, NOW);
    expect(plan.providerMessageIds).toEqual([]);
  });
});

describe('planTrashBatch with more messages than one confirmation moves', () => {
  it('takes the oldest first, says how many are left, and cuts the same ones whatever the input order', () => {
    const many = Array.from({ length: MAX_TRASH_BATCH + 3 }, (_, i) => ({
      ...CANDIDATES[0]!,
      providerMessageId: `n${i}`,
      sender: 'muitas@example.test',
      receivedAt: new Date(Date.UTC(2024, 0, 1) + i * 60_000),
      sizeBytes: 1,
    }));

    const plan = planTrashBatch(many, { senders: ['muitas@example.test'] }, NOW);

    expect(plan).toMatchObject({ messageCount: MAX_TRASH_BATCH, totalBytes: MAX_TRASH_BATCH, remainingCount: 3 });
    expect(plan.providerMessageIds[0]).toBe('n0');
    expect(plan.providerMessageIds).not.toContain(`n${MAX_TRASH_BATCH}`);
    expect(planTrashBatch(many.toReversed(), { senders: ['muitas@example.test'] }, NOW)).toEqual(plan);
  });
});
