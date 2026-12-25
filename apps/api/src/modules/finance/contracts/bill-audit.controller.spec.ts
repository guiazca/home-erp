import { describe, expect, it, vi } from 'vitest';
import { BillAuditController } from './contracts.controller';
import type { ContractAuditService } from './contract-audit.service';

const H = '00000000-0000-4000-8000-00000000000a';
const BILL = '00000000-0000-4000-8000-0000000000b1';
const TX = '00000000-0000-4000-8000-0000000000f1';
const AUTH = { userId: '00000000-0000-4000-8000-0000000000a1' } as never;

/** The audit service where the decision is saved, but the re-audit after it fails. */
function controller(reauditFails: boolean) {
  const audit = {
    linkPayment: vi.fn(() => Promise.resolve({ linked: true })),
    unlinkPayment: vi.fn(() => Promise.resolve({ unlinked: true })),
    auditBill: vi.fn(() => (reauditFails ? Promise.reject(new Error('boom')) : Promise.resolve({}))),
  };
  return { controller: new BillAuditController(audit as unknown as ContractAuditService), audit };
}

describe('re-audit after linking or unlinking a payment (senior review, 01b FIN-38)', () => {
  it('still returns the saved link when the re-audit fails afterwards', async () => {
    const { controller: c, audit } = controller(true);
    await expect(c.link(H, AUTH, BILL, { transactionId: TX })).resolves.toEqual({ linked: true });
    expect(audit.linkPayment).toHaveBeenCalledOnce();
  });

  it('still returns the saved unlink when the re-audit fails afterwards', async () => {
    const { controller: c, audit } = controller(true);
    await expect(c.unlink(H, AUTH, BILL, TX, { reason: 'engano' })).resolves.toEqual({ unlinked: true });
    expect(audit.unlinkPayment).toHaveBeenCalledOnce();
  });

  it('passes the unlink reason on to the audit service (FIN-27)', async () => {
    const { controller: c, audit } = controller(false);
    await c.unlink(H, AUTH, BILL, TX, { reason: 'Pagamento lançado por engano' });
    expect(audit.unlinkPayment).toHaveBeenCalledWith(H, BILL, TX, 'Pagamento lançado por engano', '00000000-0000-4000-8000-0000000000a1');
  });
});
