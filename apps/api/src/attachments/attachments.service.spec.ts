import { describe, expect, it, vi } from 'vitest';
import { AttachmentsService } from './attachments.service';

// Synthetic PDF: only the signature matters for the type check.
const PDF = Buffer.from('%PDF-1.4\n% synthetic test document\n', 'latin1');

function build(transactionFails: boolean) {
  const prisma = {
    contract: { findFirst: vi.fn(() => Promise.resolve({ id: 'contract-1' })) },
    $transaction: vi.fn(() =>
      transactionFails ? Promise.reject(new Error('database unavailable')) : Promise.resolve(undefined),
    ),
  };
  const storage = {
    put: vi.fn((_household: string, _key: string, _data: Buffer) => Promise.resolve()),
    delete: vi.fn((_household: string, _key: string) => Promise.resolve()),
  };
  const service = new AttachmentsService(prisma as never, storage as never);
  const upload = { bytes: PDF, filename: 'contrato.pdf', declaredType: 'application/pdf' };
  return { service, storage, upload };
}

describe('attachment write is undone when the database write fails', () => {
  it('removes the stored blob and reports the failure, so no orphan is left behind', async () => {
    const { service, storage, upload } = build(true);

    await expect(service.attach('household-1', { contractId: 'contract-1' }, upload)).rejects.toThrow(
      'database unavailable',
    );

    expect(storage.put).toHaveBeenCalledTimes(1);
    const storedKey = storage.put.mock.calls[0]![1];
    expect(storage.delete).toHaveBeenCalledWith('household-1', storedKey);
  });

  it('keeps the blob when the database write succeeds', async () => {
    const { service, storage, upload } = build(false);

    await service.attach('household-1', { contractId: 'contract-1' }, upload);

    expect(storage.delete).not.toHaveBeenCalled();
  });
});
