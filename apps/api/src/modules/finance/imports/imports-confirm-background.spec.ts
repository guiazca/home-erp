// #157: a confirmação corre em segundo plano, com estado e progresso persistidos.
// Cobre: uma só execução por lote, isolamento entre households, progresso, resultado
// final, falha registada, recuperação no arranque e consulta do estado.
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ImportsService, type ConfirmResult } from './imports.service';

const HOUSEHOLD = 'h1';
const OTHER_HOUSEHOLD = 'h2';
const BATCH = 'b1';
const EMPTY_RESULT: ConfirmResult = { imported: 0, skipped: 0, errors: [], skippedLines: [] };
const selections = (n: number) => Array.from({ length: n }, (_, i) => ({ recordId: `r${i}`, categoryId: 'c1' }));

function build(options: { batchStatus?: string; claimCount?: number; visibleTo?: string } = {}) {
  const prisma = {
    importBatch: {
      // Mirrors the household filter of the real query.
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(
          where.householdId === (options.visibleTo ?? HOUSEHOLD)
            ? { status: options.batchStatus ?? 'PREVIEWED', confirmationState: 'IDLE' }
            : null,
        ),
      ),
      updateMany: vi.fn((_args: unknown) => Promise.resolve({ count: options.claimCount ?? 1 })),
    },
  };
  const service = new ImportsService(prisma as never, {} as never, {} as never, {} as never, {} as never);
  vi.spyOn(service as unknown as { assertBatchVisible: (...a: unknown[]) => Promise<void> }, 'assertBatchVisible').mockResolvedValue(
    undefined,
  );
  return { service, prisma };
}

const updates = (prisma: ReturnType<typeof build>['prisma']) =>
  prisma.importBatch.updateMany.mock.calls.map((c) => (c[0] as { data: Record<string, unknown> }).data);

describe('ImportsService.startConfirm (#157)', () => {
  it('starts a run and marks the batch as running with its total', async () => {
    const { service, prisma } = build();
    vi.spyOn(service, 'confirm').mockResolvedValue(EMPTY_RESULT);
    await service.startConfirm(HOUSEHOLD, BATCH, selections(3));
    const claim = prisma.importBatch.updateMany.mock.calls[0]![0] as { where: Record<string, unknown>; data: Record<string, unknown> };
    expect(claim.where).toMatchObject({ id: BATCH, householdId: HOUSEHOLD, confirmationState: { not: 'RUNNING' } });
    expect(claim.data).toMatchObject({ confirmationState: 'RUNNING', confirmationTotal: 3, confirmationDone: 0 });
  });

  it('refuses a second start while one is running, instead of racing it', async () => {
    const { service, prisma } = build({ claimCount: 0 });
    const confirm = vi.spyOn(service, 'confirm').mockResolvedValue(EMPTY_RESULT);
    await expect(service.startConfirm(HOUSEHOLD, BATCH, selections(2))).rejects.toBeInstanceOf(ConflictException);
    expect(confirm).not.toHaveBeenCalled();
    expect(prisma.importBatch.updateMany).toHaveBeenCalledTimes(1);
  });

  it('does not start a batch of another household', async () => {
    const { service } = build({ visibleTo: OTHER_HOUSEHOLD });
    const confirm = vi.spyOn(service, 'confirm').mockResolvedValue(EMPTY_RESULT);
    await expect(service.startConfirm(HOUSEHOLD, BATCH, selections(1))).rejects.toBeInstanceOf(NotFoundException);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('refuses a batch that is already confirmed', async () => {
    const { service } = build({ batchStatus: 'CONFIRMED' });
    await expect(service.startConfirm(HOUSEHOLD, BATCH, selections(1))).rejects.toBeInstanceOf(BadRequestException);
  });

  it('stores progress while running and the final result when done', async () => {
    const { service, prisma } = build();
    vi.spyOn(service, 'confirm').mockImplementation(async (_h, _b, sel, _a, progress) => {
      for (let i = 0; i < sel.length; i++) await progress?.(i);
      return { ...EMPTY_RESULT, imported: sel.length };
    });
    const { run } = await service.startConfirm(HOUSEHOLD, BATCH, selections(60));
    const result = await run;
    expect(result.imported).toBe(60);
    const written = updates(prisma);
    // Written every 25 lines while running, then the final state.
    expect(written).toEqual(expect.arrayContaining([{ confirmationDone: 25 }, { confirmationDone: 50 }]));
    expect(written.at(-1)).toMatchObject({ confirmationState: 'DONE', confirmationDone: 60, confirmationResult: result });
  });

  it('records a refusal of the run as FAILED with its message code, and rejects the run', async () => {
    const { service, prisma } = build();
    vi.spyOn(service, 'confirm').mockRejectedValue(new BadRequestException({ messageCode: 'IMPORT_ACCOUNT_ARCHIVED' }));
    const { run } = await service.startConfirm(HOUSEHOLD, BATCH, selections(1));
    await expect(run).rejects.toBeInstanceOf(BadRequestException);
    expect(updates(prisma).at(-1)).toMatchObject({ confirmationState: 'FAILED', confirmationError: 'IMPORT_ACCOUNT_ARCHIVED' });
  });

  it('records an unexpected error as FAILED with a generic code', async () => {
    const { service, prisma } = build();
    vi.spyOn(service, 'confirm').mockRejectedValue(new Error('database went away'));
    const { run } = await service.startConfirm(HOUSEHOLD, BATCH, selections(1));
    await expect(run).rejects.toThrow('database went away');
    expect(updates(prisma).at(-1)).toMatchObject({ confirmationState: 'FAILED', confirmationError: 'IMPORT_CONFIRMATION_FAILED' });
  });
});

describe('ImportsService recovery and status (#157)', () => {
  it('on startup, a confirmation still marked as running is marked interrupted', async () => {
    const { service, prisma } = build();
    await service.onModuleInit();
    expect(prisma.importBatch.updateMany).toHaveBeenCalledWith({
      where: { confirmationState: 'RUNNING' },
      data: { confirmationState: 'FAILED', confirmationError: 'IMPORT_CONFIRMATION_INTERRUPTED' },
    });
  });

  it('reports the result only once the confirmation is done', async () => {
    const { service, prisma } = build();
    prisma.importBatch.findFirst.mockResolvedValueOnce({
      confirmationState: 'RUNNING',
      confirmationTotal: 10,
      confirmationDone: 4,
      confirmationError: null,
      confirmationResult: EMPTY_RESULT,
    } as never);
    expect(await service.getConfirmation(HOUSEHOLD, BATCH, {} as never)).toEqual({
      state: 'RUNNING',
      total: 10,
      done: 4,
      error: null,
      result: null,
    });
  });

  it('does not show a batch of another household', async () => {
    const { service } = build({ visibleTo: OTHER_HOUSEHOLD });
    (service as unknown as { assertBatchVisible: ReturnType<typeof vi.fn> }).assertBatchVisible.mockRejectedValueOnce(
      new NotFoundException({ messageCode: 'IMPORT_NOT_FOUND' }),
    );
    await expect(service.getConfirmation(HOUSEHOLD, BATCH, {} as never)).rejects.toBeInstanceOf(NotFoundException);
  });
});

// IMP-R20: the re-audit after reversed benefit purchases is part of the confirmation. The batch
// is marked DONE only after it, so a failed re-audit leaves the batch FAILED and never confirmed.
describe('ImportsService.startConfirm: re-audit before the batch is marked done (IMP-R20)', () => {
  it('runs the re-audit before writing DONE, and records FAILED when it fails', async () => {
    const { service, prisma } = build();
    vi.spyOn(service, 'confirm').mockResolvedValue(EMPTY_RESULT);
    const order: string[] = [];
    const afterConfirm = vi.fn(() => {
      order.push('reaudit');
      return Promise.reject(new Error('base indisponível'));
    });
    prisma.importBatch.updateMany.mockImplementation((args: unknown) => {
      const { data } = args as { data: Record<string, unknown> };
      if (data.confirmationState === 'DONE') order.push('done');
      if (data.confirmationState === 'FAILED') order.push('failed');
      return Promise.resolve({ count: 1 });
    });

    const { run } = await service.startConfirm(HOUSEHOLD, BATCH, selections(1), undefined, afterConfirm);
    await expect(run).rejects.toThrow('base indisponível');

    expect(afterConfirm).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['reaudit', 'failed']);
  });

  it('still re-audits when the confirmation itself fails part way (IMP-R08)', async () => {
    const { service, prisma } = build();
    vi.spyOn(service, 'confirm').mockRejectedValue(new Error('falhou a meio'));
    const afterConfirm = vi.fn(() => Promise.resolve());

    const { run } = await service.startConfirm(HOUSEHOLD, BATCH, selections(2), undefined, afterConfirm);
    await expect(run).rejects.toThrow('falhou a meio');

    expect(afterConfirm).toHaveBeenCalledTimes(1);
    expect(updates(prisma)).toEqual(expect.arrayContaining([expect.objectContaining({ confirmationState: 'FAILED' })]));
    expect(updates(prisma).some((d) => d.confirmationState === 'DONE')).toBe(false);
  });
});
