import { describe, expect, it, vi } from 'vitest';
import { destinations, getPreview, type PreviewPorts } from './import-preview';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/*
 * What became of each line of an import (TRC-008): the movement it stands for, and the
 * reason it was refused when it was not imported. The stand-in database honours the
 * household filters, so a movement of another household never shows up.
 */

type Rec = {
  id: string;
  isImported: boolean;
  refusal: 'REFUSED' | 'SKIPPED' | null;
  refusalReason: string | null;
};

function fake(opts: {
  own?: Array<{ id: string; householdId: string; status: string; importedRecordId: string }>;
  links?: Array<{ importedRecordId: string; householdId: string; transaction: { id: string; householdId: string; status: string } }>;
}) {
  const transaction = {
    findMany: vi.fn((args: { where: { householdId: string; importedRecordId: { in: string[] } } }) =>
      Promise.resolve(
        (opts.own ?? []).filter(
          (t) => t.householdId === args.where.householdId && args.where.importedRecordId.in.includes(t.importedRecordId),
        ),
      ),
    ),
  };
  const importedRecordLink = {
    findMany: vi.fn((args: { where: { householdId: string; importedRecordId: { in: string[] } } }) =>
      Promise.resolve(
        (opts.links ?? [])
          .filter(
            (l) =>
              l.householdId === args.where.householdId &&
              args.where.importedRecordId.in.includes(l.importedRecordId) &&
              l.transaction.householdId === args.where.householdId,
          )
          .map((l) => ({ importedRecordId: l.importedRecordId, transaction: { id: l.transaction.id, status: l.transaction.status } })),
      ),
    ),
  };
  const ports = { prisma: { transaction, importedRecordLink } as unknown as PrismaService, storage: {} } as unknown as PreviewPorts;
  return { ports, transaction, importedRecordLink };
}

const run = (ports: PreviewPorts, records: Rec[]) => destinations(ports, 'h1', records);

describe('destinations: what became of each line of an import', () => {
  it('a line imported with its own movement points to that movement, with no refusal', async () => {
    const { ports } = fake({ own: [{ id: 'tx-1', householdId: 'h1', status: 'CLEARED', importedRecordId: 'r1' }] });

    const out = await run(ports, [{ id: 'r1', isImported: true, refusal: null, refusalReason: null }]);

    expect(out.get('r1')).toEqual({ imported: true, transaction: { id: 'tx-1', status: 'CLEARED' }, refusal: null });
  });

  it('a refused line shows its refusal and the reason stored with it', async () => {
    const { ports } = fake({});

    const out = await run(ports, [
      { id: 'r2', isImported: false, refusal: 'REFUSED', refusalReason: JSON.stringify({ code: 'IMPORT_REASON_IDENTICAL_IMPORTED' }) },
    ]);

    expect(out.get('r2')).toEqual({
      imported: false,
      transaction: null,
      refusal: { kind: 'REFUSED', reason: { code: 'IMPORT_REASON_IDENTICAL_IMPORTED' } },
    });
  });

  it('a skipped line without a stored reason shows the skip with no reason', async () => {
    const { ports } = fake({});

    const out = await run(ports, [{ id: 'r3', isImported: false, refusal: 'SKIPPED', refusalReason: null }]);

    expect(out.get('r3')!.refusal).toEqual({ kind: 'SKIPPED', reason: null });
  });

  it('a line that was never refused and is not imported shows no refusal', async () => {
    const { ports } = fake({});

    const out = await run(ports, [{ id: 'r4', isImported: false, refusal: null, refusalReason: null }]);

    expect(out.get('r4')).toEqual({ imported: false, transaction: null, refusal: null });
  });

  it('a line that stands for a movement through a link has no refusal, even if an earlier try was refused', async () => {
    const { ports } = fake({
      links: [{ importedRecordId: 'r5', householdId: 'h1', transaction: { id: 'tx-link', householdId: 'h1', status: 'CLEARED' } }],
    });

    const out = await run(ports, [{ id: 'r5', isImported: false, refusal: 'REFUSED', refusalReason: null }]);

    expect(out.get('r5')).toEqual({ imported: false, transaction: { id: 'tx-link', status: 'CLEARED' }, refusal: null });
  });

  it("a link prevails over the line's own movement: reconciling moves a line to a new movement", async () => {
    const { ports } = fake({
      own: [{ id: 'tx-own', householdId: 'h1', status: 'CLEARED', importedRecordId: 'r6' }],
      links: [{ importedRecordId: 'r6', householdId: 'h1', transaction: { id: 'tx-moved', householdId: 'h1', status: 'PENDING' } }],
    });

    const out = await run(ports, [{ id: 'r6', isImported: true, refusal: null, refusalReason: null }]);

    expect(out.get('r6')!.transaction).toEqual({ id: 'tx-moved', status: 'PENDING' });
  });

  it('never shows a movement of another household, neither own nor linked', async () => {
    const { ports } = fake({
      own: [{ id: 'tx-other', householdId: 'h2', status: 'CLEARED', importedRecordId: 'r7' }],
      links: [{ importedRecordId: 'r8', householdId: 'h1', transaction: { id: 'tx-other-linked', householdId: 'h2', status: 'CLEARED' } }],
    });

    const out = await run(ports, [
      { id: 'r7', isImported: true, refusal: null, refusalReason: null },
      { id: 'r8', isImported: false, refusal: null, refusalReason: null },
    ]);

    expect(out.get('r7')).toEqual({ imported: true, transaction: null, refusal: null });
    expect(out.get('r8')).toEqual({ imported: false, transaction: null, refusal: null });
  });

  it('reads both sources for the page of lines only, scoped to the household', async () => {
    const { ports, transaction, importedRecordLink } = fake({});

    await run(ports, [
      { id: 'p1', isImported: false, refusal: null, refusalReason: null },
      { id: 'p2', isImported: false, refusal: null, refusalReason: null },
    ]);

    expect(transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { householdId: 'h1', importedRecordId: { in: ['p1', 'p2'] } } }),
    );
    // The exact clause, not a subset: the stand-in filters by household itself, so only this
    // assertion notices a query that drops `transaction: { householdId }` (senior review, IMP-T11).
    expect(importedRecordLink.findMany).toHaveBeenCalledWith({
      where: { householdId: 'h1', importedRecordId: { in: ['p1', 'p2'] }, transaction: { householdId: 'h1' } },
      select: expect.anything(),
    });
  });
});

describe('getPreview: a batch the viewer may not see is not found', () => {
  function previewPorts(batch: { accountId: string | null; visibleTo?: string[] } | null, hiddenAccounts: string[] = []) {
    const findFirst = vi.fn((args: { where: { OR?: Array<{ accountId?: { notIn: string[] } | null }> } }) => {
      if (!batch) return Promise.resolve(null);
      // Honours the visibility clause the code adds for a viewer with hidden accounts.
      const notIn = args.where.OR?.[1]?.accountId?.notIn ?? [];
      if (batch.accountId && notIn.includes(batch.accountId)) return Promise.resolve(null);
      return Promise.resolve({ id: 'batch-1', householdId: 'h1', accountId: batch.accountId, status: 'PREVIEWED', account: null });
    });
    const financialAccount = { findMany: vi.fn(() => Promise.resolve(hiddenAccounts.map((id) => ({ id })))) };
    const prisma = { importBatch: { findFirst }, financialAccount, importedRecord: { findMany: vi.fn(() => Promise.resolve([])) } };
    return { ports: { prisma, storage: {} } as unknown as PreviewPorts, findFirst };
  }

  it('answers not found for a batch that does not exist in this household', async () => {
    const { ports } = previewPorts(null);

    await expect(getPreview(ports, 'h1', 'batch-x', { role: 'OWNER', personId: null })).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_NOT_FOUND' },
    });
  });

  it('answers no account for a batch that has none yet', async () => {
    const { ports } = previewPorts({ accountId: null });

    await expect(getPreview(ports, 'h1', 'batch-1', { role: 'OWNER', personId: null })).rejects.toMatchObject({
      response: { messageCode: 'IMPORT_NO_ACCOUNT' },
    });
  });

  it('a member sees the batch of an account held by another person (ADR-0050: global visibility)', async () => {
    const { ports, findFirst } = previewPorts({ accountId: 'acc-held-by-other' }, ['acc-held-by-other']);

    const outcome = await getPreview(ports, 'h1', 'batch-1', { role: 'MEMBER', personId: 'p-me' }).catch(
      (e: { response?: { messageCode?: string } }) => e,
    );

    expect((outcome as { response?: { messageCode?: string } }).response?.messageCode).not.toBe('IMPORT_NOT_FOUND');
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'batch-1', householdId: 'h1' }) }),
    );
  });

  it('the owner sees the batch of any account, so no hidden accounts are looked up', async () => {
    const { ports } = previewPorts({ accountId: 'acc-hidden' }, ['acc-hidden']);
    const hidden = (ports.prisma as unknown as { financialAccount: { findMany: ReturnType<typeof vi.fn> } }).financialAccount.findMany;

    // The rest of the preview needs a database this stand-in does not have; the visibility step is what is checked.
    const outcome = await getPreview(ports, 'h1', 'batch-1', { role: 'OWNER', personId: null }).catch(
      (e: { response?: { messageCode?: string } }) => e,
    );

    expect(hidden).not.toHaveBeenCalled();
    expect((outcome as { response?: { messageCode?: string } }).response?.messageCode).not.toBe('IMPORT_NOT_FOUND');
  });
});
