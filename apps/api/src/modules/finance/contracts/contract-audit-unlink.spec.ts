import { describe, expect, it, vi } from 'vitest';
import { ContractAuditService } from './contract-audit.service';

const H = '00000000-0000-4000-8000-00000000000a';
const BILL = '00000000-0000-4000-8000-0000000000b1';
const TX = '00000000-0000-4000-8000-0000000000f1';
const ACTOR = '00000000-0000-4000-8000-0000000000a1';

vi.mock('./bill-settlement', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./bill-settlement')>()),
  revokeStaleAdjustments: vi.fn(() => Promise.resolve()),
}));

/** A transaction client holding one link, which the unlink removes. */
function service() {
  const auditCreate = vi.fn(() => Promise.resolve({}));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    billPayment: {
      findFirst: vi.fn(() => Promise.resolve({ id: 'link-1', amount: { toString: () => '42.50' } })),
      delete: vi.fn(() => Promise.resolve({})),
    },
    auditEvent: { create: auditCreate },
  };
  const prisma = { $transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
  return { audit: new ContractAuditService(prisma as never), auditCreate };
}

describe('unlinkPayment audit trail (FIN-27)', () => {
  it('records the reason given for the unlink in the audit event', async () => {
    const { audit, auditCreate } = service();
    await audit.unlinkPayment(H, BILL, TX, 'Pagamento lançado por engano', ACTOR);
    const data = (auditCreate.mock.calls[0] as unknown as [{ data: { reason: string; action: string } }])[0].data;
    expect(data.action).toBe('bill.payment_unlinked');
    expect(data.reason).toContain('Pagamento lançado por engano');
    expect(data.reason).toContain(`transaction=${TX}`);
    expect(data.reason).toContain('amount=42.50');
  });
});
