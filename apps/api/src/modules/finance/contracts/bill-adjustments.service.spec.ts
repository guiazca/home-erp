import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { BillAdjustmentsService } from './bill-adjustments.service';
import { lockBillStanding } from './bill-settlement';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/*
 * Decisions on money returned by a paid bill (C7-C). The standing of the bill is the
 * one the settlement computes (its own spec proves that); here it is given, so the rules
 * of the service are what is tested: never more than what is pending, a positive amount
 * in the currency's precision, scoped to the bill and the household, and revocable only once.
 */

vi.mock('./bill-settlement', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./bill-settlement')>();
  return { ...actual, lockBillStanding: vi.fn() };
});

const H = 'h1';
const BILL = 'bill-1';
const ACTOR = 'u1';

type Standing = { pending: string; billed: string; outstanding: string };

function build(opts: { pending?: string; found?: boolean; adjustments?: Array<Record<string, unknown>> } = {}) {
  const standing: Standing = { pending: opts.pending ?? '30', billed: '100', outstanding: '0' };
  const found = opts.found === false ? null : { bill: { id: BILL, currency: 'EUR' }, standing };
  vi.mocked(lockBillStanding).mockResolvedValue(found as never);
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    billAdjustment: {
      create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve({})),
      findMany: vi.fn((_a: { where: Record<string, unknown> }) => Promise.resolve(opts.adjustments ?? [])),
      findFirst: vi.fn((_a: { where: Record<string, unknown> }) => Promise.resolve(null as Record<string, unknown> | null)),
      update: vi.fn((_a: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise.resolve({})),
    },
    auditEvent: { create: vi.fn((_a: { data: Record<string, unknown> }) => Promise.resolve({})) },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) };
  const service = new BillAdjustmentsService(prisma as unknown as PrismaService);
  return { service, tx };
}

describe('BillAdjustmentsService.create: never more than what is pending', () => {
  it('records a reduction within the pending amount, with the note trimmed, and audits it', async () => {
    const { service, tx } = build({ pending: '30' });

    const out = await service.create(H, BILL, { kind: 'REDUCTION', amount: '12.5', note: '  desconto da operadora  ' }, ACTOR);

    expect(out).toEqual({ id: expect.any(String) });
    const data = tx.billAdjustment.create.mock.calls[0]![0].data;
    expect(data).toMatchObject({ householdId: H, billId: BILL, kind: 'REDUCTION', note: 'desconto da operadora', createdById: ACTOR });
    expect(tx.auditEvent.create.mock.calls[0]![0].data).toMatchObject({
      householdId: H,
      action: 'bill.adjustment_recorded',
      entityId: BILL,
    });
  });

  it('accepts exactly the pending amount, the limit itself', async () => {
    const { service, tx } = build({ pending: '30' });

    await service.create(H, BILL, { kind: 'REDUCTION', amount: '30' });

    expect(tx.billAdjustment.create).toHaveBeenCalledOnce();
  });

  it('refuses more than the pending amount, says what is pending, and records nothing', async () => {
    const { service, tx } = build({ pending: '30' });

    await expect(service.create(H, BILL, { kind: 'REOPENED', amount: '30.01' })).rejects.toMatchObject({
      response: { messageCode: 'CONTRACT_AMOUNT_EXCEEDS_PENDING' },
    });
    expect(tx.billAdjustment.create).not.toHaveBeenCalled();
    expect(tx.auditEvent.create).not.toHaveBeenCalled();
  });

  it('refuses a bill with nothing pending, whatever the amount', async () => {
    const { service, tx } = build({ pending: '0' });

    await expect(service.create(H, BILL, { kind: 'REDUCTION', amount: '0.01' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.billAdjustment.create).not.toHaveBeenCalled();
  });

  it('refuses a zero or negative amount', async () => {
    const { service, tx } = build({ pending: '30' });

    for (const amount of ['0', '-5']) {
      await expect(service.create(H, BILL, { kind: 'REDUCTION', amount })).rejects.toMatchObject({
        response: { messageCode: 'CONTRACT_AMOUNT_NOT_POSITIVE' },
      });
    }
    expect(tx.billAdjustment.create).not.toHaveBeenCalled();
  });

  it('refuses an amount with more decimals than the currency has (cents, for EUR)', async () => {
    const { service, tx } = build({ pending: '30' });

    await expect(service.create(H, BILL, { kind: 'REDUCTION', amount: '1.005' })).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.billAdjustment.create).not.toHaveBeenCalled();
  });

  it('takes the bill under lock within the household, and answers not found for a bill of another household', async () => {
    const { service } = build({ found: false });

    await expect(service.create('h2', BILL, { kind: 'REDUCTION', amount: '1' })).rejects.toMatchObject({
      response: { messageCode: 'CONTRACT_BILL_NOT_FOUND' },
    });
    expect(vi.mocked(lockBillStanding)).toHaveBeenCalledWith(expect.anything(), 'h2', BILL);
  });
});

describe('BillAdjustmentsService.revoke: a decision is withdrawn once, with a reason', () => {
  it('refuses a revocation without a reason, before reading anything', async () => {
    const { service, tx } = build();

    await expect(service.revoke(H, BILL, 'adj-1', '   ', ACTOR)).rejects.toMatchObject({
      response: { messageCode: 'CONTRACT_REASON_REQUIRED' },
    });
    expect(tx.billAdjustment.findFirst).not.toHaveBeenCalled();
  });

  it('withdraws the decision with the trimmed reason and audits it', async () => {
    const { service, tx } = build();
    tx.billAdjustment.findFirst.mockResolvedValueOnce({ id: 'adj-1', kind: 'REDUCTION', amount: '10', revokedAt: null });

    expect(await service.revoke(H, BILL, 'adj-1', ' valor errado ', ACTOR)).toEqual({ id: 'adj-1', revoked: true });
    expect(tx.billAdjustment.findFirst.mock.calls[0]![0].where).toEqual({ id: 'adj-1', householdId: H, billId: BILL });
    expect(tx.billAdjustment.update.mock.calls[0]![0].data).toMatchObject({ revokedById: ACTOR, revokeReason: 'valor errado' });
    expect(tx.auditEvent.create.mock.calls[0]![0].data.action).toBe('bill.adjustment_revoked');
  });

  it('refuses to revoke a decision that is already revoked', async () => {
    const { service, tx } = build();
    tx.billAdjustment.findFirst.mockResolvedValueOnce({ id: 'adj-1', kind: 'REDUCTION', amount: '10', revokedAt: new Date() });

    await expect(service.revoke(H, BILL, 'adj-1', 'de novo', ACTOR)).rejects.toMatchObject({
      response: { messageCode: 'CONTRACT_DECISION_ALREADY_REVOKED' },
    });
    expect(tx.billAdjustment.update).not.toHaveBeenCalled();
  });

  it('answers not found for a decision of another bill or household', async () => {
    const { service, tx } = build();

    await expect(service.revoke(H, BILL, 'adj-other', 'motivo', ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.billAdjustment.update).not.toHaveBeenCalled();
  });
});

describe('BillAdjustmentsService.detail', () => {
  it("shows the standing and the history, with each decision's revocation", async () => {
    const created = new Date('2026-12-02T10:00:00Z');
    const revoked = new Date('2026-12-03T10:00:00Z');
    const { service } = build({
      adjustments: [
        { id: 'a1', kind: 'REDUCTION', amount: '10', note: null, createdAt: created, revokedAt: null, revokeReason: null },
        { id: 'a2', kind: 'REOPENED', amount: '4', note: 'erro', createdAt: created, revokedAt: revoked, revokeReason: 'engano' },
      ],
    });

    const out = await service.detail(H, BILL);

    expect(out).toMatchObject({ billId: BILL, currency: 'EUR', pending: '30', billed: '100', outstanding: '0' });
    expect(out.adjustments[1]).toMatchObject({
      id: 'a2',
      kind: 'REOPENED',
      note: 'erro',
      createdAt: created.toISOString(),
      revokedAt: revoked.toISOString(),
      revokeReason: 'engano',
    });
    expect(out.adjustments[0]!.revokedAt).toBeNull();
  });

  it('answers not found for a bill of another household', async () => {
    const { service } = build({ found: false });

    await expect(service.detail('h2', BILL)).rejects.toMatchObject({ response: { messageCode: 'CONTRACT_BILL_NOT_FOUND' } });
  });
});
