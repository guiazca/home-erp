import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { divergenceReadModels, type DivergenceSource } from './divergence-context';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/*
 * The context an alert is read with. The stand-in database honours the household
 * filters the reads carry, so a record of another household stays invisible here.
 * Expected values are written out by hand.
 */

const D = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const dec = (v: string) => new Prisma.Decimal(v);

type Rows = {
  transactions?: Array<{ id: string; householdId: string; date: Date; billId: string | null }>;
  charges?: Array<{ id: string; householdId: string; dueDate: Date; contractId: string | null }>;
  bills?: Array<{
    id: string;
    householdId: string;
    contractId: string | null;
    totalAmount: Prisma.Decimal;
    periodStart: Date;
    periodEnd: Date;
    provider: { id: string; name: string };
  }>;
  contracts?: Array<{ id: string; householdId: string; name: string; provider: { id: string; name: string } }>;
  attachments?: Array<{
    id: string;
    billId: string | null;
    transactionId: string | null;
    label: string | null;
    file: { originalName: string };
  }>;
};

function fakePrisma(rows: Rows = {}) {
  const inList = (where: { in: string[] } | undefined, id: string) => !where || where.in.includes(id);
  const db = {
    transaction: {
      findMany: vi.fn((args: { where: { id: { in: string[] }; householdId: string } }) =>
        Promise.resolve((rows.transactions ?? []).filter((t) => t.householdId === args.where.householdId && inList(args.where.id, t.id))),
      ),
    },
    expectedCharge: {
      findMany: vi.fn((args: { where: { id: { in: string[] }; rule: { householdId: string } } }) =>
        Promise.resolve(
          (rows.charges ?? [])
            .filter((c) => c.householdId === args.where.rule.householdId && inList(args.where.id, c.id))
            .map((c) => ({ id: c.id, dueDate: c.dueDate, rule: { contractId: c.contractId } })),
        ),
      ),
    },
    bill: {
      findMany: vi.fn((args: { where: { id: { in: string[] }; householdId: string } }) =>
        Promise.resolve((rows.bills ?? []).filter((b) => b.householdId === args.where.householdId && inList(args.where.id, b.id))),
      ),
    },
    contract: {
      findMany: vi.fn((args: { where: { id: { in: string[] }; householdId: string } }) =>
        Promise.resolve((rows.contracts ?? []).filter((c) => c.householdId === args.where.householdId && inList(args.where.id, c.id))),
      ),
    },
    // The attachment read has no household filter of its own: it is keyed by the bill and
    // transaction ids the alert already resolved (known gap, reported on the pull request that adds this file).
    attachment: {
      findMany: vi.fn((args: { where: { OR: Array<{ billId?: { in: string[] }; transactionId?: { in: string[] } }> } }) =>
        Promise.resolve(
          (rows.attachments ?? []).filter((a) =>
            args.where.OR.some((c) =>
              c.billId
                ? a.billId !== null && c.billId.in.includes(a.billId)
                : a.transactionId !== null && (c.transactionId?.in.includes(a.transactionId) ?? false),
            ),
          ),
        ),
      ),
    },
  };
  return { db, prisma: db as unknown as PrismaService };
}

const discrepancy = (over: Partial<DivergenceSource['discrepancy']> = {}): DivergenceSource['discrepancy'] => ({
  type: 'OVERBILLED',
  expectedAmount: null,
  actualAmount: null,
  deltaAmount: null,
  currency: null,
  billId: null,
  evidence: null,
  ...over,
});

const alert = (id: string, over: Partial<DivergenceSource> = {}, d: Partial<DivergenceSource['discrepancy']> = {}): DivergenceSource => ({
  id,
  currency: 'EUR',
  subjectType: null,
  subjectId: null,
  discrepancy: discrepancy(d),
  ...over,
});

/** Money comes out at money scale ("80.000000"); compare the value, not the spelling. */
const money = (v: string | null) => (v === null ? null : dec(v).toString());
const amountsOf = (c: { amounts: Record<string, string | null> }) =>
  Object.fromEntries(Object.entries(c.amounts).map(([k, v]) => [k, k === 'currency' ? v : money(v)]));

const provider = { id: 'prov-1', name: 'Operadora' };
const contract = { id: 'contract-1', householdId: 'h1', name: 'Fibra', provider };
const bill = {
  id: 'bill-1',
  householdId: 'h1',
  contractId: 'contract-1',
  totalAmount: dec('100'),
  periodStart: D('2026-03-01'),
  periodEnd: D('2026-03-31'),
  provider,
};

describe('divergenceReadModels: the context an alert is read with', () => {
  it('reads an alert about a bill: its period, its contract, the amounts and the group', async () => {
    const { prisma } = fakePrisma({ bills: [bill], contracts: [contract] });

    const out = await divergenceReadModels(prisma, 'h1', [
      alert('a1', { subjectType: 'Bill', subjectId: 'bill-1' }, { expectedAmount: dec('80'), deltaAmount: dec('20') }),
    ]);

    const model = out.get('a1')!;
    expect(model.groupKey).toBe('contract:contract-1|OVERBILLED');
    expect({ ...model.context, amounts: amountsOf(model.context) }).toEqual({
      provider: { id: 'prov-1', name: 'Operadora' },
      contract: { id: 'contract-1', name: 'Fibra' },
      period: { start: '2026-03-01', end: '2026-03-31' },
      amounts: { currency: 'EUR', expected: '80', billed: '100', debited: null, difference: '20' },
      documents: [],
      bill: { id: 'bill-1' },
      transaction: null,
    });
  });

  it('groups by provider when the bill has no contract, and by the alert itself when nothing ties it to one', async () => {
    const loose = { ...bill, contractId: null };
    const { prisma } = fakePrisma({ bills: [loose] });

    const out = await divergenceReadModels(prisma, 'h1', [
      alert('by-provider', { subjectType: 'Bill', subjectId: 'bill-1' }),
      alert('alone'),
    ]);

    expect(out.get('by-provider')!.groupKey).toBe('provider:prov-1|OVERBILLED');
    expect(out.get('by-provider')!.context.contract).toBeNull();
    expect(out.get('alone')!.groupKey).toBe('alert:alone|OVERBILLED');
    expect(out.get('alone')!.context).toMatchObject({ provider: null, contract: null, period: null, bill: null, transaction: null });
  });

  it('reads an alert about a bank transaction: its date is the period and its debit is the amount', async () => {
    const { prisma } = fakePrisma({
      transactions: [{ id: 'tx-1', householdId: 'h1', date: D('2026-03-05'), billId: null }],
    });

    const out = await divergenceReadModels(prisma, 'h1', [
      alert('t1', { subjectType: 'Transaction', subjectId: 'tx-1' }, { actualAmount: dec('42.5') }),
    ]);

    const context = out.get('t1')!.context;
    expect(context.period).toEqual({ start: '2026-03-05', end: '2026-03-05' });
    expect(context.transaction).toEqual({ id: 'tx-1' });
    expect(money(context.amounts.debited)).toBe('42.5');
    expect(context.bill).toBeNull();
  });

  it('takes the period and the contract from the expected charge named in the evidence when there is no bill', async () => {
    const { prisma } = fakePrisma({
      charges: [{ id: 'chg-1', householdId: 'h1', dueDate: D('2026-02-10'), contractId: 'contract-1' }],
      contracts: [contract],
    });

    const out = await divergenceReadModels(prisma, 'h1', [alert('c1', {}, { evidence: { expectedChargeId: 'chg-1' } })]);

    expect(out.get('c1')!.context.period).toEqual({ start: '2026-02-10', end: '2026-02-10' });
    expect(out.get('c1')!.context.contract).toEqual({ id: 'contract-1', name: 'Fibra' });
    expect(out.get('c1')!.groupKey).toBe('contract:contract-1|OVERBILLED');
  });

  it('lists the attached documents of the bill, labelled by the file name when the label is empty', async () => {
    const { prisma } = fakePrisma({
      bills: [bill],
      contracts: [contract],
      attachments: [
        { id: 'att-1', billId: 'bill-1', transactionId: null, label: 'Fatura março', file: { originalName: 'x.pdf' } },
        { id: 'att-2', billId: 'bill-1', transactionId: null, label: null, file: { originalName: 'contrato.pdf' } },
        { id: 'att-3', billId: 'other-bill', transactionId: null, label: 'Outra', file: { originalName: 'y.pdf' } },
      ],
    });

    const out = await divergenceReadModels(prisma, 'h1', [alert('d1', { subjectType: 'Bill', subjectId: 'bill-1' })]);

    expect(out.get('d1')!.context.documents).toEqual([
      { id: 'att-1', label: 'Fatura março', source: 'BILL', sourceId: 'bill-1' },
      { id: 'att-2', label: 'contrato.pdf', source: 'BILL', sourceId: 'bill-1' },
    ]);
  });

  it('never reads a bill, contract or charge of another household', async () => {
    const { prisma } = fakePrisma({
      bills: [{ ...bill, id: 'bill-h2', householdId: 'h2' }],
      contracts: [{ ...contract, householdId: 'h2' }],
      charges: [{ id: 'chg-h2', householdId: 'h2', dueDate: D('2026-02-10'), contractId: 'contract-1' }],
      transactions: [{ id: 'tx-h2', householdId: 'h2', date: D('2026-03-05'), billId: null }],
    });

    const out = await divergenceReadModels(prisma, 'h1', [
      alert('x1', { subjectType: 'Bill', subjectId: 'bill-h2' }),
      alert('x2', { subjectType: 'Transaction', subjectId: 'tx-h2' }),
      alert('x3', {}, { evidence: { expectedChargeId: 'chg-h2' } }),
    ]);

    expect(out.get('x1')!.context).toMatchObject({ bill: null, provider: null, contract: null, period: null });
    expect(out.get('x2')!.context).toMatchObject({ transaction: null, period: null });
    expect(out.get('x3')!.context).toMatchObject({ period: null, contract: null });
    // The foreign bill id is not echoed back, and nothing of that bill is read into the context.
    expect(out.get('x1')!.context.amounts.billed).toBeNull();
  });

  it('answers each household query scoped to the household', async () => {
    const { prisma, db } = fakePrisma({ bills: [bill], contracts: [contract] });

    await divergenceReadModels(prisma, 'h1', [alert('s1', { subjectType: 'Bill', subjectId: 'bill-1' })]);

    expect(db.bill.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ householdId: 'h1' }) }));
    expect(db.contract.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ householdId: 'h1' }) }));
  });

  it('reads the bill once for several alerts about it, not once per alert', async () => {
    const { prisma, db } = fakePrisma({ bills: [bill], contracts: [contract] });

    await divergenceReadModels(prisma, 'h1', [
      alert('m1', { subjectType: 'Bill', subjectId: 'bill-1' }),
      alert('m2', { subjectType: 'Bill', subjectId: 'bill-1' }),
      alert('m3', { subjectType: 'Bill', subjectId: 'bill-1' }),
    ]);

    expect(db.bill.findMany).toHaveBeenCalledTimes(1);
  });

  it('returns no models for no alerts, without touching the database', async () => {
    const { prisma, db } = fakePrisma();

    const out = await divergenceReadModels(prisma, 'h1', []);

    expect(out.size).toBe(0);
    expect(db.transaction.findMany).not.toHaveBeenCalled();
    expect(db.bill.findMany).not.toHaveBeenCalled();
  });
});
