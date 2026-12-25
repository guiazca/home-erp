import { describe, expect, it, vi } from 'vitest';
import { divergenceReadModels, type DivergenceSource } from './divergence-context';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/*
 * Regression: an alert of one household that names a bill of another must not expose that
 * bill's attachments. The attachment has no household column; it is reached only through
 * the bill or transaction, so only ids already resolved inside the household may be used.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function prismaWith(opts: {
  bills?: Array<{ id: string; householdId: string }>;
  attachments: Array<{
    id: string;
    billId: string | null;
    transactionId: string | null;
    label: string | null;
    file: { originalName: string };
  }>;
}) {
  const attachment = {
    findMany: vi.fn((args: { where: { OR: Array<{ billId?: { in: string[] }; transactionId?: { in: string[] } }> } }) =>
      Promise.resolve(
        opts.attachments.filter((a) =>
          args.where.OR.some((c) =>
            c.billId
              ? a.billId !== null && c.billId.in.includes(a.billId)
              : a.transactionId !== null && (c.transactionId?.in.includes(a.transactionId) ?? false),
          ),
        ),
      ),
    ),
  };
  const bills = (opts.bills ?? []).map((b) => ({
    contractId: null,
    totalAmount: null,
    periodStart: D('2026-01-01'),
    periodEnd: D('2026-01-31'),
    provider: null,
    ...b,
  }));
  const prisma = {
    transaction: { findMany: vi.fn(() => Promise.resolve([])) },
    expectedCharge: { findMany: vi.fn(() => Promise.resolve([])) },
    bill: {
      findMany: vi.fn((args: { where: { id: { in: string[] }; householdId: string } }) =>
        Promise.resolve(bills.filter((b) => b.householdId === args.where.householdId && args.where.id.in.includes(b.id))),
      ),
    },
    contract: { findMany: vi.fn(() => Promise.resolve([])) },
    attachment,
  };
  return { prisma: prisma as unknown as PrismaService, attachment };
}

const alertOn = (billId: string): DivergenceSource => ({
  id: 'a1',
  currency: 'EUR',
  subjectType: 'Bill',
  subjectId: billId,
  discrepancy: {
    type: 'OVERBILLED',
    expectedAmount: null,
    actualAmount: null,
    deltaAmount: null,
    currency: null,
    billId: null,
    evidence: null,
  },
});

describe('divergenceReadModels: attachments of another household stay out of the context', () => {
  it("lists no document of another household's bill, and does not echo that bill as its own", async () => {
    const { prisma } = prismaWith({
      bills: [{ id: 'bill-h1', householdId: 'h1' }],
      attachments: [{ id: 'att-h2', billId: 'bill-h2', transactionId: null, label: 'Fatura alheia', file: { originalName: 'alheia.pdf' } }],
    });

    const out = await divergenceReadModels(prisma, 'h1', [alertOn('bill-h2')]);

    expect(out.get('a1')!.context.documents).toEqual([]);
    expect(out.get('a1')!.context.bill).toBeNull();
  });

  it('asks the attachment read only for ids resolved inside the household', async () => {
    const { prisma, attachment } = prismaWith({
      bills: [{ id: 'bill-h1', householdId: 'h1' }],
      attachments: [],
    });

    await divergenceReadModels(prisma, 'h1', [alertOn('bill-h2')]);

    const ids = JSON.stringify(attachment.findMany.mock.calls);
    expect(ids).not.toContain('bill-h2');
  });

  it('restricts the attachment read to files of the household too, not only to the resolved ids (senior review 01b FIN-48)', async () => {
    const { prisma, attachment } = prismaWith({
      bills: [{ id: 'bill-h1', householdId: 'h1' }],
      attachments: [],
    });

    await divergenceReadModels(prisma, 'h1', [alertOn('bill-h1')]);

    const where = (attachment.findMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where).toMatchObject({ file: { householdId: 'h1' } });
  });

  it("still lists the documents of the household's own bill", async () => {
    const { prisma } = prismaWith({
      bills: [{ id: 'bill-h1', householdId: 'h1' }],
      attachments: [{ id: 'att-1', billId: 'bill-h1', transactionId: null, label: null, file: { originalName: 'fatura.pdf' } }],
    });

    const out = await divergenceReadModels(prisma, 'h1', [alertOn('bill-h1')]);

    expect(out.get('a1')!.context.documents).toEqual([{ id: 'att-1', label: 'fatura.pdf', source: 'BILL', sourceId: 'bill-h1' }]);
  });
});
