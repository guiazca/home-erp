import { describe, expect, it, vi } from 'vitest';
import type { MailCleanupPlan } from './mail-cleanup';
import { MailTrashError, assertTrashConfirmed, trashPlannedMessages } from './mail-trash';
import type { MailTrashProvider } from './mail-provider';

/** Synthetic plans only (ADR-0055, emenda de 28/12/2026: only messages.trash, never delete). */
const plan = (overrides: Partial<MailCleanupPlan> = {}): MailCleanupPlan => ({
  action: 'move-to-trash',
  requiresConfirmation: true,
  providerMessageIds: ['m1', 'm2'],
  accountIds: ['acc-1'],
  messageCount: 2,
  totalBytes: 4096,
  remainingCount: 0,
  ...overrides,
});

describe('assertTrashConfirmed (ADR-0055, point 5: explicit confirmation before any move)', () => {
  it('accepts a confirmation that repeats the planned count and total size', () => {
    expect(() => assertTrashConfirmed(plan(), { messageCount: 2, totalBytes: 4096 })).not.toThrow();
  });

  it('rejects a confirmation whose count differs from the plan', () => {
    expect(() => assertTrashConfirmed(plan(), { messageCount: 3, totalBytes: 4096 })).toThrow(MailTrashError);
  });

  it('rejects a confirmation whose total size differs from the plan', () => {
    expect(() => assertTrashConfirmed(plan(), { messageCount: 2, totalBytes: 1 })).toThrow(MailTrashError);
  });

  it('rejects an empty plan so an empty selection never touches the mailbox', () => {
    const empty = plan({ providerMessageIds: [], messageCount: 0, totalBytes: 0 });
    expect(() => assertTrashConfirmed(empty, { messageCount: 0, totalBytes: 0 })).toThrow(MailTrashError);
  });

  it('rejects a plan that does not require confirmation', () => {
    const unconfirmable = { ...plan(), requiresConfirmation: false } as unknown as MailCleanupPlan;
    expect(() => assertTrashConfirmed(unconfirmable, { messageCount: 2, totalBytes: 4096 })).toThrow(MailTrashError);
  });

  it('rejects a plan whose message ids do not match its declared count', () => {
    expect(() => assertTrashConfirmed(plan({ messageCount: 5 }), { messageCount: 5, totalBytes: 4096 })).toThrow(MailTrashError);
  });
});

describe('trashPlannedMessages', () => {
  it('moves each planned message to the trash, in plan order, after confirmation', async () => {
    const trashMessage = vi.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
    const provider: MailTrashProvider = { trashMessage };

    const result = await trashPlannedMessages(provider, plan(), { messageCount: 2, totalBytes: 4096 });

    expect(trashMessage.mock.calls).toEqual([['m1'], ['m2']]);
    expect(result).toEqual({ trashed: 2 });
  });

  it('does not call the provider when the confirmation does not match', async () => {
    const trashMessage = vi.fn().mockResolvedValue(undefined);

    await expect(trashPlannedMessages({ trashMessage }, plan(), { messageCount: 1, totalBytes: 4096 })).rejects.toThrow(MailTrashError);
    expect(trashMessage).not.toHaveBeenCalled();
  });

  it('stops at a provider failure and reports which ones were already trashed', async () => {
    const trashMessage = vi
      .fn<(id: string) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('gmail request failed with status 500'));

    await expect(trashPlannedMessages({ trashMessage }, plan(), { messageCount: 2, totalBytes: 4096 })).rejects.toMatchObject({
      name: 'MailTrashError',
      movedIds: ['m1'],
    });
    expect(trashMessage).toHaveBeenCalledTimes(2);
  });
});
