import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { DocumentInboxService } from './document-inbox.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { TransactionsService } from '../transactions/transactions.service';

// Synthetic QR: every value is invented, no real NIF, number or total.
const H_A = '00000000-0000-4000-8000-00000000000a';
const H_B = '00000000-0000-4000-8000-00000000000b';
const USER = '00000000-0000-4000-8000-0000000000u1'.replace('u1', '11');
const FOREIGN = '00000000-0000-4000-8000-0000000000f0';
const RAW =
  'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT SINT/1*H:ATSINT-1*I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:abcd*R:1234';

function fakePrisma(
  opts: { existing?: { id: string; status: string } | null; ownedCursor?: boolean; raceWinner?: { id: string; status: string } } = {},
) {
  const create = vi.fn((_args: unknown) => Promise.resolve({}));
  const audit = vi.fn((_args: unknown) => Promise.resolve({}));
  const findUnique = vi.fn((_args: unknown) => {
    if (opts.raceWinner && create.mock.calls.length > 0) return Promise.resolve(opts.raceWinner);
    return Promise.resolve(opts.existing ?? null);
  });
  const findFirst = vi.fn((_args: unknown) => Promise.resolve(opts.ownedCursor ? { id: FOREIGN } : null));
  const findMany = vi.fn((_args: unknown) => Promise.resolve([]));
  const tx = { documentInboxItem: { create }, auditEvent: { create: audit } };
  const prisma = {
    documentInboxItem: { create, findUnique, findFirst, findMany },
    auditEvent: { create: audit },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { prisma, create, audit, findUnique, findFirst, findMany };
}

const service = (prisma: ReturnType<typeof fakePrisma>['prisma']) =>
  new DocumentInboxService(prisma as unknown as PrismaService, {} as unknown as TransactionsService);
const actor = { userId: USER, actor: 'AI' as const };

describe('DocumentInboxService.submitQr (#231, ADR-0037)', () => {
  it('stores a pending item for the household of the request, and only the fiscal fields', async () => {
    const f = fakePrisma();
    const result = await service(f.prisma).submitQr(H_A, actor, RAW);

    expect(result).toMatchObject({ status: 'PENDING', duplicate: false });
    expect(f.create).toHaveBeenCalledTimes(1);
    const data = (f.create.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ householdId: H_A, issuerNif: '123456789', customerNif: '999999990', createdByActor: 'AI' });
    expect(data.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.documentDate).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(data.totalTaxes).toBe('23.00');
    expect(data.grossTotal).toBe('123.00');
    expect(data.status).toBeUndefined(); // the column default (PENDING) applies
    // The raw text is never stored: no column carries the whole QR.
    expect(JSON.stringify(data)).not.toContain(RAW);
  });

  it('writes an audit event for the submission, with the actor and no raw text', async () => {
    const f = fakePrisma();
    await service(f.prisma).submitQr(H_A, actor, RAW);
    const audit = (f.audit.mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(audit).toMatchObject({ householdId: H_A, action: 'document_inbox.submitted', actorType: 'AI', actorId: USER });
    expect(JSON.stringify(audit)).not.toContain(RAW);
  });

  it('looks for a duplicate inside the household only, and returns it without writing', async () => {
    const f = fakePrisma({ existing: { id: FOREIGN, status: 'PENDING' } });
    const result = await service(f.prisma).submitQr(H_A, actor, RAW);

    expect(result).toEqual({ id: FOREIGN, status: 'PENDING', duplicate: true, warnings: [] });
    expect(f.create).not.toHaveBeenCalled();
    const where = (f.findUnique.mock.calls[0]![0] as { where: { householdId_contentHash: { householdId: string } } }).where;
    expect(where.householdId_contentHash.householdId).toBe(H_A);
  });

  it('treats the same document from another household as new: duplicates never cross households', async () => {
    const f = fakePrisma({ existing: null });
    const result = await service(f.prisma).submitQr(H_B, actor, RAW);
    expect(result.duplicate).toBe(false);
    expect((f.create.mock.calls[0]![0] as { data: { householdId: string } }).data.householdId).toBe(H_B);
  });

  it('refuses an invalid QR before any write, with the reasons', async () => {
    const f = fakePrisma();
    await expect(service(f.prisma).submitQr(H_A, actor, 'A:12*B:1')).rejects.toBeInstanceOf(BadRequestException);
    expect(f.create).not.toHaveBeenCalled();
    expect(f.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns the winner when two submissions of the same document race (unique key P2002)', async () => {
    const f = fakePrisma();
    // First look-up: nothing yet. The insert loses the race. The second look-up finds the winner.
    f.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: FOREIGN, status: 'PENDING' });
    f.prisma.$transaction.mockImplementationOnce(() =>
      Promise.reject(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' })),
    );
    const result = await service(f.prisma).submitQr(H_A, actor, RAW);
    expect(result).toEqual({ id: FOREIGN, status: 'PENDING', duplicate: true, warnings: [] });
  });

  it('rethrows any other database error', async () => {
    const f = fakePrisma();
    f.prisma.$transaction.mockImplementationOnce(() => Promise.reject(new Error('falha de ligação')));
    await expect(service(f.prisma).submitQr(H_A, actor, RAW)).rejects.toThrow('falha de ligação');
  });
});

describe('DocumentInboxService.list (pilha de revisão)', () => {
  it('lists only the pending items of the household', async () => {
    const f = fakePrisma();
    await service(f.prisma).list(H_A, {});
    const args = f.findMany.mock.calls[0]![0] as { where: Record<string, unknown> };
    expect(args.where).toEqual({ householdId: H_A, status: 'PENDING' });
  });

  it('answers a foreign cursor with an empty page and reads nothing', async () => {
    const f = fakePrisma({ ownedCursor: false });
    const page = await service(f.prisma).list(H_A, { cursor: FOREIGN });
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(f.findMany).not.toHaveBeenCalled();
    const where = (f.findFirst.mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    // The cursor is looked up in the household, whatever its status: a reviewed cursor item must not end the list (FIN-49).
    expect(where).toEqual({ id: FOREIGN, householdId: H_A });
  });
});
