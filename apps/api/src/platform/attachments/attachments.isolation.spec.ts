import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AttachmentsService } from './attachments.service';

// Negative isolation tests (senior review 02 L1-03): every read and write names the household
// of the caller, and a row of another household behaves as if it did not exist.
const HOUSEHOLD_A = 'household-a';
const HOUSEHOLD_B = 'household-b';
const PDF = Buffer.from('%PDF-1.4\n% synthetic test document\n', 'latin1');
const SHA = createHash('sha256').update(PDF).digest('hex');

// A fake database: each parent and attachment belongs to one household, and lookups filter by household.
function build(opts: { storedBytes?: Buffer } = {}) {
  const contracts = [{ id: 'contract-b', householdId: HOUSEHOLD_B }];
  const bills = [{ id: 'bill-b', householdId: HOUSEHOLD_B }];
  const attachments = [
    {
      id: 'att-b',
      contractId: 'contract-b',
      billId: null,
      label: 'contrato',
      createdAt: new Date('2026-12-01T00:00:00Z'),
      file: {
        householdId: HOUSEHOLD_B,
        storageKey: 'key-b',
        originalName: 'contrato.pdf',
        mimeDetected: 'application/pdf',
        mimeDeclared: 'application/pdf',
        sizeBytes: PDF.length,
        sha256: SHA,
      },
    },
  ];
  const prisma = {
    contract: {
      findFirst: vi.fn(({ where }: { where: { id: string; householdId: string } }) =>
        Promise.resolve(contracts.find((c) => c.id === where.id && c.householdId === where.householdId) ?? null),
      ),
    },
    bill: {
      findFirst: vi.fn(({ where }: { where: { id: string; householdId: string } }) =>
        Promise.resolve(bills.find((b) => b.id === where.id && b.householdId === where.householdId) ?? null),
      ),
    },
    attachment: {
      findFirst: vi.fn(({ where }: { where: { id: string; file: { householdId: string } } }) =>
        Promise.resolve(attachments.find((a) => a.id === where.id && a.file.householdId === where.file.householdId) ?? null),
      ),
      findMany: vi.fn(({ where }: { where: { contractId?: string; billId?: string; file: { householdId: string } } }) =>
        Promise.resolve(attachments.filter((a) => a.contractId === where.contractId && a.file.householdId === where.file.householdId)),
      ),
    },
    $transaction: vi.fn(() => Promise.resolve(undefined)),
  };
  const storage = {
    put: vi.fn(() => Promise.resolve()),
    get: vi.fn(() => Promise.resolve(opts.storedBytes ?? PDF)),
    delete: vi.fn(() => Promise.resolve()),
  };
  const service = new AttachmentsService(prisma as never, storage as never);
  return { service, prisma, storage };
}

const upload = { bytes: PDF, filename: 'contrato.pdf', declaredType: 'application/pdf' };

describe('attachments: other household is invisible (senior review 02 L1-03)', () => {
  it('refuses to attach to a contract of another household, and stores nothing', async () => {
    const { service, storage } = build();
    await expect(service.attach(HOUSEHOLD_A, { contractId: 'contract-b' }, upload)).rejects.toMatchObject({
      response: { messageCode: 'ATTACHMENT_CONTRACT_NOT_FOUND' },
    });
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('refuses to attach to a bill of another household, and stores nothing', async () => {
    const { service, storage } = build();
    await expect(service.attach(HOUSEHOLD_A, { billId: 'bill-b' }, upload)).rejects.toMatchObject({
      response: { messageCode: 'ATTACHMENT_BILL_NOT_FOUND' },
    });
    expect(storage.put).not.toHaveBeenCalled();
  });

  it('lists nothing for a contract of another household, without reading the attachments', async () => {
    const { service, prisma } = build();
    await expect(service.list(HOUSEHOLD_A, { contractId: 'contract-b' })).rejects.toMatchObject({
      response: { messageCode: 'ATTACHMENT_CONTRACT_NOT_FOUND' },
    });
    expect(prisma.attachment.findMany).not.toHaveBeenCalled();
  });

  it('downloads nothing: another household attachment is not found and its blob is never read', async () => {
    const { service, storage } = build();
    await expect(service.download(HOUSEHOLD_A, 'att-b')).rejects.toMatchObject({
      response: { messageCode: 'ATTACHMENT_NOT_FOUND' },
    });
    expect(storage.get).not.toHaveBeenCalled();
  });

  it('the owning household downloads its own attachment', async () => {
    const { service } = build();
    await expect(service.download(HOUSEHOLD_B, 'att-b')).resolves.toMatchObject({ filename: 'contrato.pdf' });
  });

  it('refuses to deliver a blob whose hash does not match the integrity record', async () => {
    const { service } = build({ storedBytes: Buffer.from('%PDF-1.4 tampered') });
    await expect(service.download(HOUSEHOLD_B, 'att-b')).rejects.toMatchObject({
      response: { messageCode: 'ATTACHMENT_INTEGRITY_MISMATCH' },
    });
  });
});
