import { describe, expect, it, vi } from 'vitest';
import { ImportsService } from './imports.service';

// Entirely synthetic statement, reduced to one movement.
const STATEMENT = [
  'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-100,00",Saída',
].join('\n');

/**
 * The file is stored before the database write. When the write fails and the
 * cleanup of the stored blob fails too, the caller must still see the write error.
 */
describe('ImportsService.createBatch failure cleanup', () => {
  it('reports the database error even when removing the orphan blob also fails', async () => {
    const prisma = {
      financialAccount: { findFirst: vi.fn(() => Promise.resolve({ id: 'acc1', currency: 'BRL', status: 'ACTIVE' })) },
      importBatch: { findFirst: vi.fn(() => Promise.resolve(null)), update: vi.fn() },
      $transaction: vi.fn(() => Promise.reject(new Error('database write failed'))),
    };
    const storage = {
      put: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.reject(new Error('storage unavailable'))),
    };
    const service = new ImportsService(prisma as never, {} as never, storage as never, {} as never, {} as never);
    vi.spyOn(service as unknown as { buildPreview: (...args: unknown[]) => Promise<unknown> }, 'buildPreview').mockResolvedValue([]);

    await expect(
      service.createBatch('h1', {
        accountId: 'acc1',
        filename: 'extrato.csv',
        content: STATEMENT,
        mapping: { date: 'x', description: 'y', amount: 'z' },
      }),
    ).rejects.toThrow('database write failed');
    expect(storage.delete).toHaveBeenCalledOnce();
  });
});
