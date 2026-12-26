import { describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// These two sentences are read on «Precisa de atenção»: the date is written for a person.
describe('RecurringService.detectMissingCharges texts', () => {
  it('writes the due date as the language writes dates, and keeps the evidence in ISO', async () => {
    const discrepancy = vi.fn();
    const review = vi.fn();
    const tx = {
      expectedCharge: { updateMany: vi.fn(() => Promise.resolve({ count: 1 })) },
      discrepancy: { create: discrepancy },
      reviewItem: { create: review },
      auditEvent: { create: vi.fn() },
    };
    const charge = {
      id: 'ch1',
      ruleId: 'r1',
      dueDate: d('2026-12-14'),
      expectedAmount: null,
      currency: 'EUR',
      rule: { id: 'r1', name: 'Água', toleranceDays: 3, contractId: null },
    };
    const prisma = {
      expectedCharge: { findMany: vi.fn(() => Promise.resolve([charge])) },
      $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    };
    const service = new RecurringService(prisma as unknown as PrismaService);
    Object.assign(service, { reconcileBilled: () => Promise.resolve(new Set()) });

    expect(await service.detectMissingCharges('household-id', d('2026-12-26'))).toBe(1);

    const written = discrepancy.mock.calls[0]![0] as { data: { explanation: string; evidence: { dueDate: string } } };
    expect(written.data.explanation).toContain('de Água a 14/12/2026.');
    expect(written.data.evidence.dueDate).toBe('2026-12-14');
    expect((review.mock.calls[0]![0] as { data: { description: string } }).data.description).toBe('Esperada a 14/12/2026.');
  });
});
