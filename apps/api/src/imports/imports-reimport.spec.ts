import { describe, expect, it, vi } from 'vitest';
import { ImportsService } from './imports.service';
import { reasonText } from './reason';
import { refusalMessage } from '../http/error-catalog';

const HOUSEHOLD = 'h1';
const OTHER_HOUSEHOLD = 'h2';
const CSV = 'date,description,amount\n2026-11-01,Synthetic shop,-5.00\n';
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };

function build(previousHousehold: string | null) {
  const tx = {
    fileObject: { create: vi.fn() },
    importBatch: { create: vi.fn() },
    importedRecord: { create: vi.fn() },
  };
  const prisma = {
    financialAccount: {
      findFirst: vi.fn(() => Promise.resolve({ id: 'acc1', currency: 'EUR', status: 'ACTIVE' })),
    },
    importBatch: {
      // Mirrors the household filter of the real query.
      findFirst: vi.fn(({ where }: { where: { householdId: string } }) =>
        Promise.resolve(
          previousHousehold === where.householdId
            ? { createdAt: new Date('2026-11-10T10:00:00Z') }
            : null,
        ),
      ),
      update: vi.fn(),
    },
    importedRecord: { findMany: vi.fn(() => Promise.resolve([])) },
    categorizationRule: { findMany: vi.fn(() => Promise.resolve([])) },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<void>) => fn(tx)),
  };
  const storage = { put: vi.fn(), delete: vi.fn() };
  const service = new ImportsService(prisma as never, {} as never, storage as never, {} as never, {} as never);
  vi.spyOn(service as unknown as { buildPreview: (...args: unknown[]) => Promise<unknown> }, 'buildPreview').mockResolvedValue([]);
  return { service, prisma };
}

const input = { accountId: 'acc1', filename: 'x.csv', content: CSV, mapping: MAPPING };

async function refusalAsync(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
  } catch (e) {
    return refusalMessage(e as { message: string; getResponse?: () => unknown });
  }
  throw new Error('expected a refusal');
}

describe('ImportsService.createBatch reimport detection', () => {
  it('warns when the same file hash was already imported for the account', async () => {
    const { service } = build(HOUSEHOLD);
    const result = await service.createBatch(HOUSEHOLD, input);
    expect(result.warnings.map(reasonText).join(' ')).toContain('2026-11-10');
  });

  it('refuses to import into an archived account', async () => {
    const { service, prisma } = build(null);
    prisma.financialAccount.findFirst.mockResolvedValueOnce({ id: 'acc1', currency: 'EUR', status: 'ARCHIVED' });
    expect(await refusalAsync(() => service.createBatch(HOUSEHOLD, input))).toMatch(/arquivada/);
  });

  it('does not warn when nothing matches', async () => {
    const { service } = build(null);
    const result = await service.createBatch(HOUSEHOLD, input);
    expect(result.warnings).toEqual([]);
  });

  it('ignores a previous import from another household', async () => {
    const { service, prisma } = build(OTHER_HOUSEHOLD);
    const result = await service.createBatch(HOUSEHOLD, input);
    expect(result.warnings).toEqual([]);
    expect(prisma.importBatch.findFirst.mock.calls[0]?.[0].where.householdId).toBe(HOUSEHOLD);
  });
});
