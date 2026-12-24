import { describe, expect, it, vi } from 'vitest';
import { ImportsService } from './imports.service';

// Entirely synthetic statement: many movements, each with its own number and text.
const ROWS = 1200;
const STATEMENT = [
  'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
  ...Array.from({ length: ROWS }, (_, i) => `02/10/2026,Pix - Enviado,LOJA EXEMPLO ${i},${i + 1},"-1,00",Saída`),
].join('\n');

/**
 * A large statement is written in bulk and inside a transaction with an explicit time limit
 * (senior review, 01 IMP-R03). One insert per row ran into the five-second default.
 */
describe('ImportsService.createBatch writes a large statement in bulk (IMP-R03)', () => {
  it('inserts the records with createMany and gives the transaction an explicit time limit', async () => {
    const createMany = vi.fn((_args: { data: unknown[] }) => Promise.resolve({ count: 0 }));
    const create = vi.fn(() => Promise.resolve({}));
    const tx = {
      fileObject: { create: vi.fn(() => Promise.resolve({})) },
      importBatch: { create: vi.fn(() => Promise.resolve({})) },
      importedRecord: { createMany, create },
    };
    const transaction = vi.fn((fn: (t: typeof tx) => Promise<unknown>, _options?: { timeout?: number }) => fn(tx));
    const prisma = {
      financialAccount: { findFirst: vi.fn(() => Promise.resolve({ id: 'acc1', currency: 'BRL', status: 'ACTIVE', type: 'BANK' })) },
      importBatch: { findFirst: vi.fn(() => Promise.resolve(null)), update: vi.fn(() => Promise.resolve({})) },
      $transaction: transaction,
    };
    const storage = { put: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()) };
    const service = new ImportsService(prisma as never, {} as never, storage as never, {} as never, {} as never);
    vi.spyOn(service as unknown as { buildPreview: (...args: unknown[]) => Promise<unknown> }, 'buildPreview').mockResolvedValue([]);

    await service.createBatch('h1', {
      accountId: 'acc1',
      filename: 'extrato.csv',
      content: STATEMENT,
      mapping: { date: 'x', description: 'y', amount: 'z' },
    });

    expect(create).not.toHaveBeenCalled();
    const written = createMany.mock.calls.reduce((sum, [args]) => sum + (args as { data: unknown[] }).data.length, 0);
    expect(written).toBe(ROWS);
    const options = transaction.mock.calls[0]![1];
    expect(options?.timeout).toBeGreaterThanOrEqual(60_000);
  });
});
